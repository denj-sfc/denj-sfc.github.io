// Holly Jolly Havoc multiplayer relay.
//
// The game itself runs in the lobby host's browser. This Worker only:
//   * hands out lobby codes and keeps the list of public lobbies (Directory),
//   * holds each lobby's settings and player list, and relays game messages
//     between the players' WebSockets (Lobby, one Durable Object per code).
//
// Routes
//   GET /api/lobbies          -> { lobbies: [...] }  public lobbies only
//   GET /api/new              -> { code }            a free lobby code
//   GET /api/lobby/:code      -> WebSocket           ?name=&create=1&title=&public=1&difficulty=
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 4;
const MAX_MESSAGE = 64 * 1024;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DIFFICULTIES = ['nice', 'naughty', 'krampus'];
const STALE_MS = 2 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS } });
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
const randomCode = () => {
  const b = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(b, (x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/lobbies') {
      const dir = env.DIRECTORY.get(env.DIRECTORY.idFromName('main'));
      return json({ lobbies: await dir.list() });
    }
    if (url.pathname === '/api/new') {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const stub = env.LOBBY.get(env.LOBBY.idFromName(code));
        if (!(await stub.isActive())) return json({ code });
      }
      return json({ error: 'No free lobby codes right now. Try again.' }, 503);
    }
    const m = url.pathname.match(/^\/api\/lobby\/([A-Z0-9]{5})$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket upgrade' }, 426);
      return env.LOBBY.get(env.LOBBY.idFromName(m[1])).fetch(req);
    }
    if (url.pathname === '/') return json({ ok: true, service: 'holly-jolly-havoc' });
    return json({ error: 'Not found' }, 404);
  },
};

// ---------------------------------------------------------------- lobby
export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.meta = null;
    ctx.blockConcurrencyWhile(async () => { this.meta = (await ctx.storage.get('meta')) || null; });
  }

  async isActive() { return this.players().length > 0; }

  // open sockets that belong to a joined player
  players(except = null) {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment();
      if (a && a.id) out.push({ ws, a });
    }
    return out;
  }
  playerList(except = null) { return this.players(except).map(({ a }) => ({ id: a.id, name: a.name, ready: !!a.ready })).sort((x, y) => x.id - y.id); }

  send(ws, obj) { try { ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch { /* socket gone */ } }
  broadcast(obj, except = null) {
    const s = JSON.stringify(obj);
    for (const { ws } of this.players(except)) this.send(ws, s);
  }
  reject(ws, msg) { this.send(ws, { sys: 'error', msg }); try { ws.close(4000, msg.slice(0, 100)); } catch { /* ignore */ } }

  async saveMeta() { await this.ctx.storage.put('meta', this.meta); }

  async fetch(req) {
    const url = new URL(req.url);
    const q = url.searchParams;
    const code = url.pathname.split('/').pop();
    const name = clean(q.get('name'), 16) || 'Elf';
    const create = q.get('create') === '1';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);

    const others = this.players(server);
    if (!others.length) {
      if (!create) { this.reject(server, 'That lobby does not exist (or everyone left).'); return new Response(null, { status: 101, webSocket: client }); }
      const diff = DIFFICULTIES.includes(q.get('difficulty')) ? q.get('difficulty') : 'naughty';
      this.meta = { code, title: clean(q.get('title'), 32) || `${name}'s lobby`, public: q.get('public') === '1', difficulty: diff, state: 'lobby', hostId: 1, nextId: 1, wave: 0 };
    } else if (create) {
      this.reject(server, 'That lobby code is already taken. Try again.'); return new Response(null, { status: 101, webSocket: client });
    } else if (others.length >= MAX_PLAYERS) {
      this.reject(server, 'That lobby is full.'); return new Response(null, { status: 101, webSocket: client });
    }
    const id = this.meta.nextId++;
    if (!others.length) this.meta.hostId = id;
    server.serializeAttachment({ id, name, ready: false });
    await this.saveMeta();
    this.send(server, { sys: 'welcome', you: id, meta: this.meta, players: this.playerList() });
    this.broadcast({ sys: 'players', players: this.playerList(), hostId: this.meta.hostId, joined: { id, name } }, server);
    await this.publish();
    await this.ctx.storage.setAlarm(Date.now() + 60 * 1000);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    const a = ws.deserializeAttachment();
    if (!a || !a.id || !this.meta) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const isHost = a.id === this.meta.hostId;

    if (msg.sys) {
      switch (msg.sys) {
        case 'ping': this.send(ws, { sys: 'pong', t: msg.t }); return;
        case 'chat': {
          const text = clean(msg.text, 140);
          if (text) this.broadcast({ sys: 'chat', from: a.id, name: a.name, text });
          return;
        }
        case 'ready': a.ready = !!msg.v; ws.serializeAttachment(a); this.broadcast({ sys: 'players', players: this.playerList(), hostId: this.meta.hostId }); return;
        case 'config': {
          if (!isHost) return;
          if (msg.title !== undefined) this.meta.title = clean(msg.title, 32) || this.meta.title;
          if (msg.public !== undefined) this.meta.public = !!msg.public;
          if (DIFFICULTIES.includes(msg.difficulty)) this.meta.difficulty = msg.difficulty;
          await this.saveMeta();
          this.broadcast({ sys: 'lobby', meta: this.meta });
          await this.publish();
          return;
        }
        case 'start': {
          if (!isHost) return;
          this.meta.state = 'playing'; this.meta.wave = 0;
          for (const p of this.players()) { p.a.ready = false; p.ws.serializeAttachment(p.a); }
          await this.saveMeta();
          this.broadcast({ sys: 'start', meta: this.meta });
          await this.publish();
          return;
        }
        case 'end': {
          if (!isHost) return;
          this.meta.state = 'lobby';
          await this.saveMeta();
          this.broadcast({ sys: 'lobby', meta: this.meta });
          await this.publish();
          return;
        }
        case 'wave': {
          if (!isHost) return;
          this.meta.wave = msg.n | 0;
          await this.saveMeta();
          await this.publish();
          return;
        }
        case 'kick': {
          if (!isHost || msg.id === a.id) return;
          const t = this.players().find((p) => p.a.id === msg.id);
          if (t) this.reject(t.ws, 'The host removed you from the lobby.');
          return;
        }
        default: return;
      }
    }

    // relay: to 'all' (everyone else), 'host', or a player id
    if (msg.d === undefined) return;
    const out = JSON.stringify({ f: a.id, d: msg.d });
    for (const p of this.players(ws)) {
      if (msg.to === 'all' || (msg.to === 'host' && p.a.id === this.meta.hostId) || msg.to === p.a.id) this.send(p.ws, out);
    }
  }

  async webSocketClose(ws, code) {
    // finish the close handshake (reserved codes can't be sent back)
    const ok = code >= 1000 && code <= 4999 && ![1004, 1005, 1006, 1015].includes(code);
    try { if (ok) ws.close(code, 'bye'); else ws.close(); } catch { /* already closed */ }
    await this.leave(ws);
  }
  async webSocketError(ws) { await this.leave(ws); }

  async leave(ws) {
    const a = ws.deserializeAttachment();
    if (!a || !a.id || !this.meta) return;
    ws.serializeAttachment(null);
    const rest = this.players(ws);
    if (!rest.length) {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      await this.directory().remove(this.meta.code);
      this.meta = null;
      return;
    }
    let hostLeft = false;
    if (a.id === this.meta.hostId) {
      hostLeft = true;
      this.meta.hostId = Math.min(...rest.map((p) => p.a.id));
      // the game lived in the old host's browser, so it ends with them
      this.meta.state = 'lobby';
    }
    await this.saveMeta();
    this.broadcast({ sys: 'players', players: this.playerList(ws), hostId: this.meta.hostId, left: { id: a.id, name: a.name }, hostLeft, meta: this.meta }, ws);
    await this.publish();
  }

  directory() { return this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('main')); }

  async publish() {
    if (!this.meta) return;
    const players = this.playerList();
    if (!this.meta.public || !players.length) { await this.directory().remove(this.meta.code); return; }
    const host = players.find((p) => p.id === this.meta.hostId);
    await this.directory().upsert({
      code: this.meta.code, title: this.meta.title, host: host ? host.name : '?', players: players.length, max: MAX_PLAYERS,
      difficulty: this.meta.difficulty, state: this.meta.state, wave: this.meta.wave,
    });
  }

  // keep the public listing fresh; tidy up if everyone vanished without a close
  async alarm() {
    if (!this.meta) return;
    if (!this.players().length) { await this.ctx.storage.deleteAll(); await this.directory().remove(this.meta.code); this.meta = null; return; }
    await this.publish();
    await this.ctx.storage.setAlarm(Date.now() + 60 * 1000);
  }
}

// ---------------------------------------------------------------- public lobby list
export class Directory extends DurableObject {
  async upsert(entry) { await this.ctx.storage.put('l:' + entry.code, { ...entry, t: Date.now() }); }
  async remove(code) { await this.ctx.storage.delete('l:' + code); }
  async list() {
    const all = await this.ctx.storage.list({ prefix: 'l:' });
    const now = Date.now(), out = [], stale = [];
    for (const [k, v] of all) {
      if (now - v.t > STALE_MS) stale.push(k);
      else out.push({ code: v.code, title: v.title, host: v.host, players: v.players, max: v.max, difficulty: v.difficulty, state: v.state, wave: v.wave });
    }
    if (stale.length) await this.ctx.storage.delete(stale);
    // open lobbies first, then fullest
    out.sort((x, y) => (x.state === 'lobby' ? 0 : 1) - (y.state === 'lobby' ? 0 : 1) || y.players - x.players);
    return out.slice(0, 50);
  }
}
