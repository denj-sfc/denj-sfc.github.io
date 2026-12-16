// WebSocket connection to the multiplayer relay (see server/src/index.js).
import { SERVER_URL, SERVER_CONFIGURED } from './net-config.js';

const http = (path) => SERVER_URL.replace(/\/$/, '') + path;

export async function listLobbies() {
  const r = await fetch(http('/api/lobbies'), { cache: 'no-store' });
  if (!r.ok) throw new Error('Server error ' + r.status);
  return (await r.json()).lobbies || [];
}
export async function newCode() {
  const r = await fetch(http('/api/new'), { cache: 'no-store' });
  const j = await r.json();
  if (!r.ok || !j.code) throw new Error(j.error || 'Could not create a lobby');
  return j.code;
}
export { SERVER_CONFIGURED };

export class Connection {
  constructor() {
    this.ws = null; this.you = 0; this.meta = null; this.players = [];
    this.onSys = () => {}; this.onMsg = () => {}; this.onClose = () => {};
    this.ping = 0; this.closedByUs = false;
  }
  get isHost() { return !!this.meta && this.meta.hostId === this.you; }

  // Resolves once the server has welcomed us into the lobby.
  open(code, params) {
    const q = new URLSearchParams(params);
    const url = http(`/api/lobby/${code}?${q}`).replace(/^http/, 'ws');
    return new Promise((resolve, reject) => {
      let done = false;
      const ws = new WebSocket(url);
      this.ws = ws;
      const fail = (msg) => { if (!done) { done = true; reject(new Error(msg)); } };
      ws.onerror = () => fail('Could not reach the multiplayer server.');
      ws.onclose = (e) => {
        fail(e.reason || 'Connection closed.');
        clearInterval(this.pingTimer);
        if (done && !this.closedByUs) this.onClose(e.reason || 'Disconnected from the server.');
      };
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.sys) {
          if (m.sys === 'error') { this.lastError = m.msg; fail(m.msg); return; }
          if (m.sys === 'welcome') {
            this.you = m.you; this.meta = m.meta; this.players = m.players;
            done = true; resolve(m);
            this.pingTimer = setInterval(() => this.sys({ sys: 'ping', t: performance.now() }), 5000);
            return;
          }
          if (m.sys === 'pong') { this.ping = Math.round(performance.now() - m.t); return; }
          if (m.sys === 'players') { this.players = m.players; if (this.meta) this.meta.hostId = m.hostId; if (m.meta) this.meta = m.meta; }
          if (m.sys === 'lobby' || m.sys === 'start') this.meta = m.meta;
          this.onSys(m);
          return;
        }
        if (m.f) this.onMsg(m.f, m.d);
      };
    });
  }
  sys(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  send(to, d) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ to, d })); }
  close() { this.closedByUs = true; clearInterval(this.pingTimer); try { this.ws?.close(1000, 'leave'); } catch { /* ignore */ } }
  name(id) { return this.players.find((p) => p.id === id)?.name || 'Elf'; }
}
