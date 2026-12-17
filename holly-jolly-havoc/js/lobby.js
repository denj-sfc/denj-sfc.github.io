// Multiplayer menus: lobby browser, lobby room, chat, and starting/leaving online games.
import { Connection, listLobbies, newCode, SERVER_CONFIGURED } from './net.js';
import { Session } from './mp.js';
import { TEAM_COLORS } from './remote.js';
import { DIFFICULTY } from './waves.js';
import { audio } from './audio.js';
import { BUILD } from './version.js';

const $ = (id) => document.getElementById(id);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const NAMES = ['Jingles', 'Sprinkles', 'Tinsel', 'Snowflake', 'Pepper', 'Holly', 'Buddy', 'Twinkle', 'Cocoa', 'Mistletoe', 'Gumdrop', 'Frosty'];

export function setupMultiplayer({ game, input, show, unlockAudio, toMenu }) {
  let conn = null, vis = 1, busy = false;

  $('mp-name').value = localStorage.getItem('hjh-name') || NAMES[(Math.random() * NAMES.length) | 0] + ((Math.random() * 90 + 10) | 0);
  const playerName = () => {
    const n = $('mp-name').value.trim().slice(0, 16) || 'Elf';
    try { localStorage.setItem('hjh-name', n); } catch { /* ignore */ }
    return n;
  };
  const status = (t, ok = false) => { $('mp-status').textContent = t; $('mp-status').classList.toggle('ok', ok); };
  const setBusy = (v) => { busy = v; for (const id of ['mp-join', 'mp-create', 'mp-refresh']) $(id).disabled = v; };

  // ------------------------------------------------------------ browser
  function open(msg = '') {
    show('mp');
    status(msg);
    if (!SERVER_CONFIGURED) { status("The multiplayer server isn't set up yet. Deploy the server/ folder and put its URL in js/net-config.js."); return; }
    refresh();
  }

  async function refresh() {
    const list = $('mp-list');
    list.innerHTML = '<div class="mp-empty">Looking for lobbies…</div>';
    try {
      const lobbies = await listLobbies();
      list.innerHTML = '';
      if (!lobbies.length) { list.innerHTML = '<div class="mp-empty">No public lobbies right now.<br>Create one and invite your friends!</div>'; return; }
      for (const l of lobbies) {
        const full = l.players >= l.max;
        const row = document.createElement('div');
        row.className = 'lob' + (full ? ' full' : '');
        const t = document.createElement('span'); t.className = 'lt'; t.textContent = l.title;
        const m = document.createElement('span'); m.className = 'lm'; m.textContent = `Host ${l.host} · ${DIFFICULTY[l.difficulty]?.name || l.difficulty}`;
        const p = document.createElement('span'); p.className = 'lp'; p.textContent = `${l.players}/${l.max}`;
        const s = document.createElement('span'); s.className = 'ls' + (l.state === 'playing' ? ' playing' : ''); s.textContent = l.state === 'playing' ? `In game · wave ${l.wave}` : 'In lobby';
        row.append(t, p, s, m);
        if (!full) row.addEventListener('click', () => join(l.code));
        list.appendChild(row);
      }
    } catch (e) {
      list.innerHTML = '<div class="mp-empty">Could not load the lobby list.</div>';
      status(e.message === 'Failed to fetch' ? 'Could not reach the multiplayer server.' : e.message);
    }
  }

  async function join(code, extra = {}) {
    if (busy) return;
    code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) { status('Lobby codes are 5 letters and numbers.'); return; }
    setBusy(true);
    status('Connecting…', true);
    const c = new Connection();
    c.onSys = onSys;
    c.onMsg = (from, d) => {
      if (d && d.ver !== undefined) { checkBuild(c, from, d.ver); return; }
      if (game.mp && game.mp.conn === c) game.mp.onMsg(from, d);
    };
    c.onClose = (reason) => { if (conn === c) lost(reason); };
    try {
      await c.open(code, { name: playerName(), ...extra });
    } catch (e) {
      setBusy(false);
      status(e.message);
      return;
    }
    setBusy(false);
    conn = c;
    $('lb-chat-log').innerHTML = '';
    c.send('all', { ver: BUILD });
    unlockAudio();
    audio.play('ui');
    if (conn.meta.state === 'playing') { sysLine('Joined a game in progress.'); startGame(); }
    else { show('lobby'); renderLobby(); sysLine(`Welcome to ${conn.meta.title}! Share the code ${conn.meta.code} to invite friends.`); }
  }

  async function create() {
    if (busy) return;
    if (!SERVER_CONFIGURED) { open(); return; }
    setBusy(true);
    status('Creating lobby…', true);
    let code;
    try { code = await newCode(); } catch (e) { setBusy(false); status(e.message === 'Failed to fetch' ? 'Could not reach the multiplayer server.' : e.message); return; }
    setBusy(false);
    await join(code, { create: '1', title: $('mp-title').value.trim() || `${playerName()}'s lobby`, public: String(vis), difficulty: $('mp-diff').value });
  }

  // ------------------------------------------------------------ lobby room
  function renderLobby() {
    if (!conn || !conn.meta) return;
    const M = conn.meta, host = conn.isHost;
    $('lb-title').textContent = M.title;
    $('lb-code').textContent = M.code;
    $('lb-vis').textContent = M.public ? '🌍 Public' : '🔒 Private';
    $('lb-count').textContent = `(${conn.players.length}/4)`;
    const ul = $('lb-players');
    ul.innerHTML = '';
    conn.players.forEach((p, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--c', hex(TEAM_COLORS[i % TEAM_COLORS.length]));
      const n = document.createElement('span'); n.className = 'pn';
      n.textContent = (p.id === M.hostId ? '👑 ' : '') + p.name + (p.id === conn.you ? ' (you)' : '');
      li.appendChild(n);
      if (p.id !== M.hostId) {
        const r = document.createElement('span'); r.className = 'rd' + (p.ready ? ' on' : ''); r.textContent = p.ready ? 'Ready' : 'Not ready';
        li.appendChild(r);
      }
      if (host && p.id !== conn.you) {
        const k = document.createElement('button'); k.className = 'kick'; k.title = 'Remove from lobby'; k.textContent = '✕';
        k.addEventListener('click', () => conn.sys({ sys: 'kick', id: p.id }));
        li.appendChild(k);
      }
      ul.appendChild(li);
    });
    for (let i = conn.players.length; i < 4; i++) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'Waiting for a player…'; ul.appendChild(li); }
    $('lb-vis-sel').value = M.public ? '1' : '0';
    $('lb-diff').value = M.difficulty;
    $('lb-vis-sel').disabled = $('lb-diff').disabled = !host;
    $('lb-start').classList.toggle('hidden', !host);
    $('lb-ready').classList.toggle('hidden', host);
    const me = conn.players.find((p) => p.id === conn.you);
    $('lb-ready').textContent = me?.ready ? '✓ Ready' : 'Ready';
    const notReady = conn.players.filter((p) => p.id !== M.hostId && !p.ready).length;
    $('lb-note').textContent = host
      ? (conn.players.length < 2 ? 'You can start alone, or wait for friends to join with the code.' : notReady ? `${notReady} player${notReady > 1 ? 's' : ''} not ready yet (you can still start).` : 'Everyone is ready!')
      : 'The host starts the game.';
  }

  function chatLine(name, text, from) {
    const idx = conn ? conn.players.findIndex((p) => p.id === from) : -1;
    const color = idx >= 0 ? hex(TEAM_COLORS[idx % TEAM_COLORS.length]) : null;
    for (const logId of ['lb-chat-log', 'chat-log']) {
      const d = document.createElement('div');
      d.className = 'chat-line';
      const b = document.createElement('b'); b.textContent = name + ': ';
      if (color) b.style.color = color;
      d.append(b, document.createTextNode(text));
      addLine(logId, d);
    }
  }
  // players on different builds can desync: tell them who should refresh
  function checkBuild(c, from, ver) {
    if (ver === BUILD || c !== conn) return;
    const who = c.name(from);
    sysLine(ver < BUILD
      ? `⚠ ${who} is on an older version (build ${ver}, you have ${BUILD}). They should refresh the page (Ctrl+Shift+R).`
      : `⚠ ${who} has a newer version (build ${ver}, you have ${BUILD}). Refresh the page (Ctrl+Shift+R) to update.`);
  }
  function sysLine(text) {
    for (const logId of ['lb-chat-log', 'chat-log']) {
      const d = document.createElement('div');
      d.className = 'chat-line sys';
      d.textContent = text;
      addLine(logId, d);
    }
  }
  function addLine(logId, d) {
    const log = $(logId);
    log.appendChild(d);
    while (log.children.length > (logId === 'chat-log' ? 6 : 60)) log.firstChild.remove();
    if (logId === 'chat-log') { setTimeout(() => { d.style.opacity = 0; }, 8000); setTimeout(() => d.remove(), 8700); }
    else log.scrollTop = log.scrollHeight;
  }

  function onSys(m) {
    switch (m.sys) {
      case 'players':
        if (m.joined) { sysLine(`${m.joined.name} joined.`); conn?.send(m.joined.id, { ver: BUILD }); }
        if (m.left) sysLine(`${m.left.name} left.`);
        if (game.mp) {
          game.mp.syncRoster();
          if (m.hostLeft && game.state === 'playing') game.gameOver('The host left, so the game ended. Head back to the lobby to play again.');
        }
        if (m.hostLeft && conn?.isHost) sysLine("You're the host now.");
        renderLobby();
        break;
      case 'lobby': renderLobby(); break;
      case 'start': startGame(); break;
      case 'chat': chatLine(m.name, m.text, m.from); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ games
  function startGame() {
    unlockAudio();
    show(null);
    game.paused = false;
    game.start(conn.meta.difficulty, new Session(game, conn));
    input.lock();
  }
  function stopGame() {
    input.unlock();
    game.state = 'menu';
    game.paused = false;
    game.chatting = false;
    game.gifts.reset();
    game.clear();
    if (game.mp) { game.mp.dispose(); game.mp = null; }
    game.hud.show(false);
    audio.music('calm');
  }
  function backToLobby() {
    stopGame();
    if (!conn) { open(); return; }
    show('lobby');
    renderLobby();
  }
  function leave() {
    const c = conn; conn = null;
    c?.close();
    stopGame();
    toMenu();
  }
  function lost(reason) {
    conn = null;
    stopGame();
    open(reason || 'Disconnected from the server.');
  }

  // ------------------------------------------------------------ in-game chat (T)
  const chatIn = $('chat-in');
  addEventListener('keydown', (e) => {
    if (!game.mp || game.state !== 'playing' || game.chatting || !input.locked) return;
    if (e.code === 'KeyT' || e.code === 'Enter') {
      e.preventDefault();
      game.chatting = true;
      chatIn.classList.remove('hidden');
      chatIn.value = '';
      setTimeout(() => chatIn.focus(), 0);
    }
  });
  chatIn.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.code === 'Enter') {
      const t = chatIn.value.trim();
      if (t && conn) conn.sys({ sys: 'chat', text: t });
      closeChat();
    } else if (e.code === 'Escape') closeChat();
  });
  chatIn.addEventListener('blur', () => closeChat());
  function closeChat() {
    if (!game.chatting) return;
    game.chatting = false;
    chatIn.classList.add('hidden');
    chatIn.blur();
    input.down.clear();
  }

  // ------------------------------------------------------------ wiring
  $('mp-refresh').addEventListener('click', () => { audio.play('ui'); refresh(); });
  $('mp-join').addEventListener('click', () => join($('mp-code').value));
  $('mp-code').addEventListener('keydown', (e) => { if (e.code === 'Enter') join($('mp-code').value); });
  $('mp-create').addEventListener('click', create);
  $('mp-back').addEventListener('click', () => { audio.play('ui'); toMenu(); });
  document.querySelectorAll('#mp-vis button').forEach((b) => b.addEventListener('click', () => {
    vis = +b.dataset.v;
    document.querySelectorAll('#mp-vis button').forEach((x) => x.classList.toggle('selected', x === b));
    $('mp-vis-note').textContent = vis ? 'Anyone can find it in the lobby list.' : 'Hidden from the list. Friends join with the code.';
  }));
  $('lb-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(conn.meta.code); $('lb-copy').textContent = 'Copied!'; } catch { $('lb-copy').textContent = conn.meta.code; }
    setTimeout(() => { $('lb-copy').textContent = 'Copy'; }, 1500);
  });
  $('lb-ready').addEventListener('click', () => {
    const me = conn?.players.find((p) => p.id === conn.you);
    conn?.sys({ sys: 'ready', v: !me?.ready });
    audio.play('ui');
  });
  $('lb-start').addEventListener('click', () => { conn?.sys({ sys: 'start' }); audio.play('ui'); });
  $('lb-leave').addEventListener('click', () => { audio.play('ui'); leave(); });
  $('lb-vis-sel').addEventListener('change', () => conn?.sys({ sys: 'config', public: $('lb-vis-sel').value === '1' }));
  $('lb-diff').addEventListener('change', () => conn?.sys({ sys: 'config', difficulty: $('lb-diff').value }));
  $('lb-chat-in').addEventListener('keydown', (e) => {
    if (e.code !== 'Enter') return;
    const t = e.target.value.trim();
    if (t && conn) conn.sys({ sys: 'chat', text: t });
    e.target.value = '';
  });

  return { open, backToLobby, leave, get online() { return !!conn; } };
}
