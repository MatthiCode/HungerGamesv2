// Couche réseau : WebRTC pair-à-pair via PeerJS.
// Le « code de partie » = identifiant PeerJS de l'hôte (préfixé). Aucun serveur de jeu à héberger :
// GitHub Pages sert uniquement les fichiers statiques.
import { CFG, PEER_OPTS } from './config.js';

const Peer = () => window.Peer;

function randomCode() {
  let s = '';
  for (let i = 0; i < CFG.CODE_LEN; i++) s += CFG.CODE_CHARS[Math.floor(Math.random() * CFG.CODE_CHARS.length)];
  return s;
}

function wrapConn(conn) {
  const w = { raw: conn, open: false, onmessage: null, onclose: null, onopen: null };
  w.send = (m) => { try { if (conn.open) conn.send(m); } catch (e) { /* ignore */ } };
  w.close = () => { try { conn.close(); } catch (e) { /* ignore */ } };
  conn.on('open', () => { w.open = true; w.onopen && w.onopen(); });
  conn.on('data', (d) => { w.onmessage && w.onmessage(d); });
  conn.on('close', () => { w.open = false; w.onclose && w.onclose(); });
  conn.on('error', () => { w.onclose && w.onclose(); });
  return w;
}

/** Crée une partie. Résout { code, peer, onConnection(cb), close() } */
export function createHostPeer() {
  return new Promise((resolve, reject) => {
    if (!Peer()) return reject(new Error('Bibliothèque réseau introuvable'));
    let tries = 0;
    const attempt = () => {
      const code = randomCode();
      const peer = new (Peer())(CFG.PEER_PREFIX + code, PEER_OPTS);
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; try { peer.destroy(); } catch (e) {} reject(new Error('Serveur de mise en relation injoignable')); } }, 12000);
      const api = { code, peer, connCb: null, onConnection(cb) { api.connCb = cb; }, close() { try { peer.destroy(); } catch (e) {} } };
      peer.on('open', () => { if (done) return; done = true; clearTimeout(timer); resolve(api); });
      peer.on('connection', (conn) => { const w = wrapConn(conn); api.connCb && api.connCb(w); });
      peer.on('error', (err) => {
        if (!done) {
          clearTimeout(timer);
          if (err.type === 'unavailable-id' && tries++ < 5) { try { peer.destroy(); } catch (e) {} return attempt(); }
          done = true; reject(new Error(err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' ? 'Serveur de mise en relation injoignable' : (err.message || err.type)));
        } else if (err.type === 'disconnected' || err.type === 'network') {
          // La signalisation peut tomber en cours de partie : les connexions existantes continuent.
        }
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    };
    attempt();
  });
}

/** Rejoint une partie. Résout une connexion encapsulée prête à l'emploi. */
export function joinPeer(code) {
  return new Promise((resolve, reject) => {
    if (!Peer()) return reject(new Error('Bibliothèque réseau introuvable'));
    const peer = new (Peer())(PEER_OPTS);
    let done = false;
    const fail = (msg) => { if (done) return; done = true; clearTimeout(timer); try { peer.destroy(); } catch (e) {} reject(new Error(msg)); };
    const timer = setTimeout(() => fail('Connexion impossible (code incorrect, ou réseau qui bloque le jeu en ligne)'), 15000);
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') fail('Aucune partie avec ce code');
      else if (!done) fail(err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' ? 'Serveur de mise en relation injoignable' : (err.message || err.type));
    });
    peer.on('open', () => {
      const conn = peer.connect(CFG.PEER_PREFIX + code, { reliable: true, serialization: 'json' });
      const w = wrapConn(conn);
      w.peer = peer;
      const prevClose = () => fail('Connexion refusée');
      w.onclose = prevClose;
      w.onopen = () => { if (done) return; done = true; clearTimeout(timer); w.onclose = null; resolve(w); };
    });
  });
}
