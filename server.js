const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
});
const wss = new WebSocketServer({ server });
const rooms = {};
const COLS = ['#e5484d','#f2b84b','#2f8f83','#5b6fd6','#c2569b','#7a9a2e','#d9772b','#3c9ad1'];
let uid = 0;

const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const bc = (r, m) => r.players.forEach(p => send(p.ws, m));
const alive = r => r.players.filter(p => p.lives > 0);
const state = r => ({
  t: 'state', phase: r.phase, host: r.players[0] && r.players[0].id, picked: r.picked,
  spin: r.spin, roll: r.roll, winner: r.winner, mode: r.mode, hit: r.hit, rollN: r.rollN,
  players: r.players.map(p => ({ id: p.id, name: p.name, emoji: p.emoji, color: p.color, lives: p.lives }))
});

function spin(r) {
  const a = alive(r);
  if (a.length < 2) { r.phase = 'over'; r.winner = a[0] ? a[0].name : 'Kimse'; r.picked = null; }
  else { r.phase = 'roll'; r.picked = a[Math.floor(Math.random() * a.length)].id; r.spin++; }
  bc(r, state(r));
}

wss.on('connection', ws => {
  let r = null, me = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join' && !r) {
      const code = String(m.room || '').trim().toUpperCase().slice(0, 12);
      const name = String(m.name || '').trim().slice(0, 14);
      if (!code || !name) return send(ws, { t: 'err', m: 'İsim ve oda kodu yaz.' });
      r = rooms[code] = rooms[code] || { code, players: [], phase: 'lobby', picked: null, spin: 0, roll: null, winner: null, mode: 'classic', hit: null, rollN: 0 };
      if (r.phase !== 'lobby' && r.phase !== 'over') { r = null; return send(ws, { t: 'err', m: 'Oyun başladı, bitmesini bekle.' }); }
      if (r.players.length >= 8) { r = null; return send(ws, { t: 'err', m: 'Oda dolu (en fazla 8 kişi).' }); }
      const emoji = String(m.emoji || '🙂').slice(0, 4);
      me = { id: ++uid, name, emoji, color: COLS[uid % 8], lives: 10, ws };
      r.players.push(me);
      send(ws, { t: 'me', id: me.id, room: code });
      bc(r, state(r));
      bc(r, { t: 'chat', name: '', text: name + ' odaya girdi.' });
    } else if (!r) return;
    else if (m.t === 'chat') {
      const text = String(m.text || '').trim().slice(0, 200);
      if (text) bc(r, { t: 'chat', name: me.name, text });
    } else if (m.t === 'start' && r.players[0] === me && r.players.length >= 2 && (r.phase === 'lobby' || r.phase === 'over')) {
      r.players.forEach(p => p.lives = 10);
      r.winner = null; r.roll = null;
      spin(r);
    } else if (m.t === 'roll' && r.phase === 'roll' && r.picked === me.id) {
      const v = 1 + Math.floor(Math.random() * 6);
      r.rollN++; r.hit = null;
      r.roll = { name: me.name, v };
      if (r.mode === 'bomb') { r.phase = 'target'; bc(r, state(r)); return; }
      me.lives = Math.max(0, me.lives - v);
      r.phase = 'wait';
      bc(r, state(r));
      setTimeout(() => { if (rooms[r.code] === r && r.phase === 'wait') spin(r); }, 3500);
    } else if (m.t === 'hit' && r.phase === 'target' && r.picked === me.id) {
      const t = r.players.find(p => p.id === m.id);
      if (!t || t === me || t.lives <= 0) return;
      t.lives = Math.max(0, t.lives - r.roll.v);
      r.roll.target = t.name; r.hit = { id: t.id, n: r.rollN };
      r.phase = 'wait';
      bc(r, state(r));
      setTimeout(() => { if (rooms[r.code] === r && r.phase === 'wait') spin(r); }, 3500);
    } else if (m.t === 'mode' && r.players[0] === me && (r.phase === 'lobby' || r.phase === 'over') && (m.mode === 'classic' || m.mode === 'bomb')) {
      r.mode = m.mode; bc(r, state(r));
    }
  });
  ws.on('close', () => {
    if (!r) return;
    r.players = r.players.filter(p => p !== me);
    if (!r.players.length) { delete rooms[r.code]; return; }
    bc(r, { t: 'chat', name: '', text: me.name + ' çıktı.' });
    if ((r.phase === 'roll' || r.phase === 'target') && r.picked === me.id) spin(r);
    else if (r.phase === 'lobby' || r.phase === 'over') bc(r, state(r));
    else { if (alive(r).length < 2 && r.phase === 'roll') spin(r); else bc(r, state(r)); }
  });
});

server.listen(process.env.PORT || 3000, () => console.log('Çalışıyor'));
