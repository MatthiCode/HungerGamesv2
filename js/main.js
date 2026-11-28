// Point d'entrée : écrans, création / jonction de partie, boucle de rendu.
import { CFG, URL_JOIN, NO_P2P } from './config.js';
import { World, islandPositions } from './world.js';
import { GameClient } from './client.js';
import { Host } from './host.js';
import { createHostPeer, joinPeer, randomCode } from './net.js';
import { createRelayHost, joinRelay } from './relay.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = new Renderer(canvas);
const input = new Input();
const ui = new UI();

let client = null, host = null, conn = null, role = null; // role: 'host' | 'guest'
let mode = 'menu';                                         // menu | lobby | game | end
let menuWorld = null;
let wakeLock = null;

// ---------- Taille du canvas : pixels « entiers » ----------
function fitCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const dw = Math.round(window.innerWidth * dpr), dh = Math.round(window.innerHeight * dpr);
  const S = Math.max(2, Math.round(Math.min(dw, dh) / 176));
  renderer.vw = Math.min(480, Math.ceil(dw / S)); renderer.vh = Math.min(480, Math.ceil(dh / S));
  canvas.width = renderer.vw; canvas.height = renderer.vh; renderer.g.imageSmoothingEnabled = false;
  const cw = renderer.vw * S / dpr, ch = renderer.vh * S / dpr;
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  canvas.style.left = (window.innerWidth - cw) / 2 + 'px'; canvas.style.top = (window.innerHeight - ch) / 2 + 'px';
}
fitCanvas();
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', () => setTimeout(fitCanvas, 200));

// ---------- Pseudo mémorisé ----------
const nameEl = $('name');
try { nameEl.value = localStorage.getItem('ir_name') || ''; } catch (e) {}
function getName() {
  let n = nameEl.value.normalize('NFC').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 10);
  if (!n) n = 'JOUEUR' + Math.floor(10 + Math.random() * 90);
  try { localStorage.setItem('ir_name', n); } catch (e) {}
  return n;
}
const codeEl = $('code');
codeEl.addEventListener('input', () => { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
if (URL_JOIN) codeEl.value = URL_JOIN;

// ---------- Client commun ----------
function makeClient(send) {
  const cl = new GameClient(send);
  cl.hooks = {
    onLobby: (m) => {
      if (mode === 'game') { input.enabled = false; }
      mode = 'lobby'; ui.show('lobby');
      ui.renderLobby(m.players, m.code, role === 'host', cl.id, m.min);
      releaseWake();
    },
    onStart: () => {
      mode = 'game'; ui.showGame(); input.enabled = true; audio.unlock(); requestWake();
      ui.hint('🏝️ Ramasse un maximum d\'objets en touchant les caisses !', 6000);
    },
    onEnd: (result) => { mode = 'end'; input.enabled = false; ui.renderEnd(result, cl.id, role === 'host'); ui.show('end'); releaseWake(); },
    onError: (msg, fatal) => { if (fatal) leave(msg); else ui.toast(msg); },
    onBanner: (kind, text) => { ui.banner(kind, text); if (kind === 'go') audio.sfx('go'); },
    onSfx: (name, x, y) => {
      if (x !== undefined && x !== null && client) { const d = Math.hypot(x - client.cam.x, y - client.cam.y); if (d > 300) return; }
      audio.sfx(name);
    },
    onKill: (name, why) => ui.feed(name + ' ' + why),
  };
  return cl;
}

async function requestWake() { try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {} }
function releaseWake() { try { wakeLock && wakeLock.release(); } catch (e) {} wakeLock = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && mode === 'game') requestWake(); });

// ---------- Créer ----------
$('btn-create').addEventListener('click', async () => {
  audio.unlock(); const name = getName();
  ui.msg('title-msg', 'Création de la partie…'); $('btn-create').disabled = true; $('btn-join').disabled = true;
  try {
    // Liaison directe (PeerJS) + relais de secours, en parallèle
    let api = null, code = null;
    const p2p = NO_P2P ? Promise.reject(new Error('p2p désactivé')) : createHostPeer();
    api = await p2p.catch(() => null);
    code = api ? api.code : randomCode();
    role = 'host';
    client = makeClient((m) => host.onClientMsg(0, m));
    host = new Host(code, name, client, api);
    client.id = 0; client.code = code;
    let relay = null;
    try { relay = await createRelayHost(code, (conn) => host.onConn(conn)); host.extras.push(relay); } catch (e) { /* relais indisponible */ }
    if (!api && !relay) { host = null; client = null; role = null; throw new Error('Impossible de créer la partie : serveurs de mise en relation injoignables'); }
    ui.msg('title-msg', '');
    host.sendLobby();
  } catch (e) { ui.msg('title-msg', '⚠️ ' + e.message, 'err'); }
  $('btn-create').disabled = false; $('btn-join').disabled = false;
});

// ---------- Rejoindre ----------
$('btn-join').addEventListener('click', async () => {
  audio.unlock(); const name = getName(); const code = codeEl.value.trim();
  if (code.length !== CFG.CODE_LEN) { ui.msg('title-msg', 'Entre le code à 5 caractères', 'err'); return; }
  ui.msg('title-msg', 'Connexion…'); $('btn-create').disabled = true; $('btn-join').disabled = true;
  try {
    let c = null;
    if (!NO_P2P) { try { c = await joinPeer(code); } catch (e) { ui.msg('title-msg', 'Liaison directe impossible, passage par le relais…'); } }
    if (!c) c = await joinRelay(code);
    conn = c; role = 'guest';
    client = makeClient((m) => c.send(m));
    c.onmessage = (m) => client && client.onMessage(m);
    c.onclose = () => { if (role === 'guest') leave('Connexion perdue avec l\'hôte'); };
    client.hello(name);
    ui.msg('title-msg', '');
  } catch (e) { ui.msg('title-msg', '⚠️ ' + e.message, 'err'); }
  $('btn-create').disabled = false; $('btn-join').disabled = false;
});

// ---------- Salon / fin ----------
$('btn-start').addEventListener('click', () => { if (host) host.start(); });
$('btn-again').addEventListener('click', () => { if (host) host.backToLobby(); });
$('btn-leave').addEventListener('click', () => leave());
$('btn-quit').addEventListener('click', () => leave());
$('btn-share').addEventListener('click', async () => {
  const code = client ? client.code : ''; const url = location.origin + location.pathname + '?join=' + code;
  const text = `Rejoins ma partie d'Île Royale ! Code : ${code}`;
  try { if (navigator.share) { await navigator.share({ title: 'Île Royale', text, url }); return; } } catch (e) { return; }
  try { await navigator.clipboard.writeText(url); ui.toast('Lien copié !'); } catch (e) { ui.toast(url, 6000); }
});

function leave(reason) {
  try {
    if (role === 'host' && host) host.stopAll();
    if (role === 'guest' && conn) { conn.onclose = null; conn.send({ t: 'leave' }); setTimeout(() => { conn.close(); try { conn.peer.destroy(); } catch (e) {} }, 150); }
  } catch (e) {}
  host = null; conn = null; client = null; role = null; mode = 'menu'; input.enabled = false; releaseWake();
  ui.show('title');
  if (reason) { ui.msg('title-msg', reason, 'err'); ui.toast(reason); }
}
window.addEventListener('pagehide', () => { try { if (role === 'host' && host) host.stopAll(); else if (conn) conn.send({ t: 'leave' }); } catch (e) {} });

// ---------- Boucle ----------
menuWorld = new World(20250611, islandPositions(4));
let last = performance.now(), time = 0, mmShown = null;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  try {
    if (client && client.started && mode !== 'lobby') {
      const inp = input.poll();
      client.update(dt, inp);
      renderer.draw(client, time);
      ui.update(client);
      const mm = $('minimap'); const showMap = client.phase === 2;
      if (showMap !== mmShown) { mmShown = showMap; mm.style.visibility = showMap ? 'visible' : 'hidden'; }
      if (showMap) renderer.drawMinimap(mm, client);
    } else {
      renderer.drawMenu(menuWorld, time);
    }
  } catch (e) { console.error(e); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Debug / tests
if (CFG.DEBUG) window.__ir = { get client() { return client; }, get host() { return host; }, input, renderer };
window.__ir_state = () => ({ mode, role, phase: client && client.phase, me: client && client.me, alive: client && client.aliveCount });
