'use strict';
/* End-to-end smoke test: two distinct players, presence, chat, job pay,
 * a shop purchase, a house purchase (owner recorded), and persistence
 * across a server restart. Run with: npm test */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3219;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cozy-test-'));
let failures = 0;
function check(label, cond, extra) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function startServer() {
  const proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr.on('data', d => process.stderr.write('[server] ' + d));
  return proc;
}
async function waitUp() {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(BASE + '/api/catalog'); if (r.ok) return; } catch (e) {}
    await sleep(150);
  }
  throw new Error('server did not come up');
}
async function call(route, token, body) {
  const res = await fetch(BASE + route, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Player-Token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

(async () => {
  let server = startServer();
  try {
    await waitUp();

    // Player A joins
    const a = await call('/api/join', null, { name: 'George', look: '😎', color: '#3366cc' });
    check('Player A (George) joins', a.status === 200 && !!a.data.token);
    check('George starts with 500 coins', a.data.state.me.coins === 500, `coins=${a.data.state.me.coins}`);

    // Player B joins — a DIFFERENT player, not a copy of George (the v1.4 bug)
    const b = await call('/api/join', null, { name: 'Marcita', look: '👩', color: '#cc3366' });
    check('Player B (Marcita) joins as her own player', b.status === 200 && b.data.token !== a.data.token && b.data.state.me.name === 'Marcita');
    check('Marcita also starts with 500 coins', b.data.state.me.coins === 500);

    // Duplicate name is refused
    const dup = await call('/api/join', null, { name: 'george', look: '😀', color: '#000000' });
    check('Duplicate player name refused', dup.status === 409);

    // Presence: Marcita moves to the café; George can see her there, online
    await call('/api/move', b.data.token, { place: 'cafe' });
    const aState = (await call('/api/state', a.data.token)).data.state;
    const marcitaSeen = aState.players.find(p => p.name === 'Marcita');
    check('Presence: George sees Marcita at the Café, online', !!marcitaSeen && marcitaSeen.place === 'cafe' && marcitaSeen.online === true);

    // Chat: George says hi; Marcita sees it with his name
    await call('/api/chat', a.data.token, { text: 'Hi Marcita, welcome to town!' });
    const bState1 = (await call('/api/state', b.data.token)).data.state;
    const msg = bState1.chat.find(m => m.text === 'Hi Marcita, welcome to town!');
    check('Chat: Marcita receives George\'s message', !!msg && msg.name === 'George');

    // Job pay: George works the café job (+40)
    const job = await call('/api/job', a.data.token, { job: 'barista' });
    check('Job pays George +40 (500 → 540)', job.status === 200 && job.data.earned === 40 && job.data.state.me.coins === 540, `coins=${job.data.state.me.coins}`);

    // Shop purchase: George buys the Baseball Cap (50) → 490, in inventory
    const buy = await call('/api/buy', a.data.token, { item: 'cap' });
    check('Shop: George buys Baseball Cap (540 → 490)', buy.status === 200 && buy.data.state.me.coins === 490 && buy.data.state.myInventory.includes('cap'), `coins=${buy.data.state.me.coins}`);

    // Persistence across a full server restart: token rejoin keeps player, coins, inventory
    const exited = new Promise(r => server.once('exit', r));
    server.kill('SIGTERM'); await exited; await sleep(200);
    server = startServer(); await waitUp();
    const rejoin = await call('/api/join', null, { token: a.data.token });
    check('Persistence: after restart, George\'s token restores his own player', rejoin.status === 200 && rejoin.data.state.me.name === 'George');
    check('Persistence: coins and inventory survive restart', rejoin.data.state.me.coins === 490 && rejoin.data.state.myInventory.includes('cap'), `coins=${rejoin.data.state.me.coins}`);

    // House buying: George earns a delivery (+60 → 550), buys the Cottage (500 → 50), owner recorded for everyone
    await call('/api/job', a.data.token, { job: 'delivery' });
    const house = await call('/api/buy-house', a.data.token, { house: 'cottage' });
    check('House: George buys Cozy Cottage (550 → 50)', house.status === 200 && house.data.state.me.coins === 50, `coins=${house.data.state.me.coins}`);
    const bState2 = (await call('/api/state', b.data.token)).data.state;
    const cottage = bState2.houses.find(h => h.id === 'cottage');
    check('House: Marcita sees the Cottage owner recorded as George', !!cottage.owner && cottage.owner.name === 'George');
    const steal = await call('/api/buy-house', b.data.token, { house: 'cottage' });
    check('House: a sold house cannot be bought again', steal.status === 409);
  } finally {
    server.kill('SIGTERM');
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
  console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} TEST(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST ERROR:', e); process.exit(1); });
