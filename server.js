'use strict';
/*
 * Cozy Hangout World — public multiplayer server (version 1.5)
 * Zero-dependency Node server (built-in http/fs only) so it can deploy
 * anywhere Node runs: Render, Railway, Fly.io, a home PC, etc.
 *
 * One shared world lives on this server. Every install creates its OWN
 * player (name, look/persona, color) with 500 starter coins. Players see
 * each other in shared places, chat on the Town Phone, do jobs for coins,
 * buy shop items, and buy Cozy Lane houses (owner recorded for all to see).
 * No real money anywhere — coins are pretend, earned only in-game.
 *
 * Storage: a single JSON file. Set DATA_DIR to a persistent volume/disk
 * path on hosts that offer one; otherwise data/ next to this file is used.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ONLINE_MS = 20000; // a player counts as "here now" if seen in last 20s

// ---------- World catalogue (shared by server + client via /api/catalog) ----------
const PLACES = [
  { id: 'square',   name: 'Town Square',        city: 'Cozy Town',   emoji: '⛲' },
  { id: 'cafe',     name: 'Cozy Café',          city: 'Cozy Town',   emoji: '☕' },
  { id: 'park',     name: 'Central Park',       city: 'Cozy Town',   emoji: '🌳' },
  { id: 'jobs',     name: 'Job Center',         city: 'Cozy Town',   emoji: '💼' },
  { id: 'shop',     name: 'Cozy Shop',          city: 'Cozy Town',   emoji: '🛍️' },
  { id: 'lane',     name: 'Cozy Lane (Houses)', city: 'Cozy Town',   emoji: '🏡' },
  { id: 'nyc',      name: 'City Lights Lounge', city: 'New York',    emoji: '🗽' },
  { id: 'la',       name: 'Sunset Lounge',      city: 'Los Angeles', emoji: '🌴' },
  { id: 'chicago',  name: 'Windy City Lounge',  city: 'Chicago',     emoji: '🌆' },
  { id: 'miami',    name: 'Beach Lounge',       city: 'Miami',       emoji: '🏖️' },
  { id: 'nashville',name: 'Music Row Lounge',   city: 'Nashville',   emoji: '🎸' },
  { id: 'seattle',  name: 'Rainy Day Lounge',   city: 'Seattle',     emoji: '🌧️' },
];
const JOBS = [
  { id: 'barista',  name: 'Help at the Café',    pay: 40, cooldownSec: 30, emoji: '☕' },
  { id: 'delivery', name: 'Delivery Run',        pay: 60, cooldownSec: 45, emoji: '📦' },
  { id: 'cleanup',  name: 'Park Cleanup',        pay: 35, cooldownSec: 30, emoji: '🧹' },
  { id: 'dj',       name: 'DJ a Lounge Set',     pay: 75, cooldownSec: 60, emoji: '🎧' },
];
const SHOP = [
  { id: 'cap',      name: 'Baseball Cap',  price: 50,  emoji: '🧢', kind: 'Clothes' },
  { id: 'partyhat', name: 'Party Hat',     price: 30,  emoji: '🎉', kind: 'Clothes' },
  { id: 'shades',   name: 'Sunglasses',    price: 40,  emoji: '🕶️', kind: 'Clothes' },
  { id: 'hoodie',   name: 'Cozy Hoodie',   price: 120, emoji: '🧥', kind: 'Clothes' },
  { id: 'bike',     name: 'Bicycle',       price: 200, emoji: '🚲', kind: 'Rides' },
  { id: 'scooter',  name: 'Scooter',       price: 350, emoji: '🛴', kind: 'Rides' },
  { id: 'car',      name: 'Cozy Car',      price: 900, emoji: '🚗', kind: 'Rides' },
];
const HOUSES = [
  { id: 'cottage', name: 'Cozy Cottage',  price: 500,  emoji: '🏠' },
  { id: 'family',  name: 'Family House',  price: 1200, emoji: '🏡' },
  { id: 'lake',    name: 'Lake House',    price: 2500, emoji: '🏖️' },
];
const LOOKS = ['😀', '😎', '🧑', '👩', '👨', '🧕', '👵', '👴', '🦊', '🐱', '🐶', '🤠'];

// ---------- Storage ----------
function emptyDb() {
  return { players: {}, chat: [], houses: {} }; // houses: houseId -> {ownerId, ownerName, at}
}
function loadDb() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const db = JSON.parse(raw);
    if (db && db.players && Array.isArray(db.chat) && db.houses) return db;
  } catch (e) { /* first run or unreadable file -> start fresh */ }
  return emptyDb();
}
let db = loadDb();
let saveTimer = null;
function flushSave() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  } catch (e) {
    console.error('save failed:', e.message);
  }
}
function saveDb() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flushSave(); }, 150);
}

// ---------- Helpers ----------
function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[<>&"]/g, '').trim().slice(0, max);
}
function publicPlayer(p) {
  return {
    id: p.id, name: p.name, look: p.look, color: p.color,
    place: p.place, coins: p.coins,
    online: Date.now() - p.lastSeen < ONLINE_MS,
    lastSeen: p.lastSeen,
  };
}
function auth(req) {
  const token = req.headers['x-player-token'];
  if (!token) return null;
  return Object.values(db.players).find(p => p.token === token) || null;
}
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 20000) req.destroy(); });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}
function worldState(me) {
  const now = Date.now();
  return {
    me: me ? publicPlayer(me) : null,
    myInventory: me ? me.inventory : [],
    myJobReadyAt: me ? me.jobReadyAt : {},
    players: Object.values(db.players).map(publicPlayer),
    chat: db.chat.slice(-60),
    houses: HOUSES.map(h => ({
      ...h,
      owner: db.houses[h.id] ? { id: db.houses[h.id].ownerId, name: db.houses[h.id].ownerName } : null,
    })),
    serverTime: now,
  };
}

// ---------- API ----------
async function api(req, res, url) {
  const route = url.pathname;

  if (route === '/api/catalog' && req.method === 'GET') {
    return sendJson(res, 200, { places: PLACES, jobs: JOBS, shop: SHOP, houses: HOUSES, looks: LOOKS, version: '1.5' });
  }

  if (route === '/api/join' && req.method === 'POST') {
    const body = await readBody(req);
    // Rejoin: a device that already has a token gets its own player back.
    if (body.token) {
      const existing = Object.values(db.players).find(p => p.token === body.token);
      if (existing) {
        existing.lastSeen = Date.now();
        saveDb();
        return sendJson(res, 200, { token: existing.token, state: worldState(existing) });
      }
    }
    const name = cleanText(body.name, 24);
    if (!name) return sendJson(res, 400, { error: 'Please choose a player name.' });
    const taken = Object.values(db.players).some(p => p.name.toLowerCase() === name.toLowerCase());
    if (taken) return sendJson(res, 409, { error: 'That name is already taken in town. Please pick another.' });
    const player = {
      id: crypto.randomUUID(),
      token: crypto.randomBytes(24).toString('hex'),
      name,
      look: LOOKS.includes(body.look) ? body.look : '😀',
      color: /^#[0-9a-fA-F]{6}$/.test(body.color || '') ? body.color : '#4a90d9',
      coins: 500,
      place: 'square',
      inventory: [],
      jobReadyAt: {},
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    db.players[player.id] = player;
    db.chat.push({ id: crypto.randomUUID(), system: true, text: `${player.name} joined Cozy Hangout! 🎉`, at: Date.now() });
    saveDb();
    return sendJson(res, 200, { token: player.token, state: worldState(player) });
  }

  // Everything below needs a signed-in player.
  const me = auth(req);
  if (!me) return sendJson(res, 401, { error: 'Not signed in. Create your player first.' });
  me.lastSeen = Date.now();

  if (route === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, { state: worldState(me) });
  }

  if (route === '/api/move' && req.method === 'POST') {
    const body = await readBody(req);
    if (!PLACES.some(p => p.id === body.place)) return sendJson(res, 400, { error: 'Unknown place.' });
    me.place = body.place;
    saveDb();
    return sendJson(res, 200, { state: worldState(me) });
  }

  if (route === '/api/chat' && req.method === 'POST') {
    const body = await readBody(req);
    const text = cleanText(body.text, 300);
    if (!text) return sendJson(res, 400, { error: 'Empty message.' });
    db.chat.push({ id: crypto.randomUUID(), playerId: me.id, name: me.name, look: me.look, color: me.color, text, at: Date.now() });
    if (db.chat.length > 300) db.chat = db.chat.slice(-300);
    saveDb();
    return sendJson(res, 200, { state: worldState(me) });
  }

  if (route === '/api/job' && req.method === 'POST') {
    const body = await readBody(req);
    const job = JOBS.find(j => j.id === body.job);
    if (!job) return sendJson(res, 400, { error: 'Unknown job.' });
    const readyAt = me.jobReadyAt[job.id] || 0;
    if (Date.now() < readyAt) {
      return sendJson(res, 429, { error: `That job needs a short rest — try again in ${Math.ceil((readyAt - Date.now()) / 1000)}s.`, state: worldState(me) });
    }
    me.coins += job.pay;
    me.jobReadyAt[job.id] = Date.now() + job.cooldownSec * 1000;
    saveDb();
    return sendJson(res, 200, { earned: job.pay, state: worldState(me) });
  }

  if (route === '/api/buy' && req.method === 'POST') {
    const body = await readBody(req);
    const item = SHOP.find(s => s.id === body.item);
    if (!item) return sendJson(res, 400, { error: 'Unknown item.' });
    if (me.inventory.includes(item.id)) return sendJson(res, 409, { error: 'You already own that.', state: worldState(me) });
    if (me.coins < item.price) return sendJson(res, 402, { error: `Not enough coins — ${item.name} costs ${item.price} and you have ${me.coins}. Try a job!`, state: worldState(me) });
    me.coins -= item.price;
    me.inventory.push(item.id);
    saveDb();
    return sendJson(res, 200, { bought: item.id, state: worldState(me) });
  }

  if (route === '/api/buy-house' && req.method === 'POST') {
    const body = await readBody(req);
    const house = HOUSES.find(h => h.id === body.house);
    if (!house) return sendJson(res, 400, { error: 'Unknown house.' });
    if (db.houses[house.id]) return sendJson(res, 409, { error: `${house.name} already belongs to ${db.houses[house.id].ownerName}.`, state: worldState(me) });
    if (me.coins < house.price) return sendJson(res, 402, { error: `Not enough coins — ${house.name} costs ${house.price} and you have ${me.coins}.`, state: worldState(me) });
    me.coins -= house.price;
    db.houses[house.id] = { ownerId: me.id, ownerName: me.name, at: Date.now() };
    db.chat.push({ id: crypto.randomUUID(), system: true, text: `${me.name} just bought the ${house.name} on Cozy Lane! 🏡`, at: Date.now() });
    saveDb();
    return sendJson(res, 200, { bought: house.id, state: worldState(me) });
  }

  return sendJson(res, 404, { error: 'Unknown API route.' });
}

// ---------- Static client ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
function serveStatic(req, res, url) {
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  file = path.normalize(file).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch(e => { console.error(e); sendJson(res, 500, { error: 'Server hiccup — try again.' }); });
  } else {
    serveStatic(req, res, url);
  }
});

if (require.main === module) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  server.listen(PORT, () => console.log(`Cozy Hangout World (public v1.5) listening on port ${PORT}, data in ${DATA_DIR}`));
  // Hosts (Render/Railway/etc.) stop the app with SIGTERM — save the world first.
  const shutdown = () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } flushSave(); process.exit(0); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
module.exports = server;
