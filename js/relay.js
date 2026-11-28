// Transport de secours : relais via un broker MQTT public en WebSocket (WSS).
// Utilisé quand la liaison WebRTC directe est impossible (4G/5G, pare-feu, Wi-Fi invité…).
// Même interface que les connexions PeerJS : { send, close, onmessage, onclose }.
import { RELAY_URLS } from './config.js';

const rid = () => Math.random().toString(36).slice(2, 10);
const topic = (code) => 'ileroyale/v1/' + code;

function connectBroker(url, timeout = 6000) {
  return new Promise((resolve, reject) => {
    if (!window.mqtt) return reject(new Error('mqtt manquant'));
    let done = false;
    const c = window.mqtt.connect(url, { clientId: 'ir_' + rid(), clean: true, reconnectPeriod: 0, connectTimeout: timeout, keepalive: 20, protocolVersion: 4 });
    const t = setTimeout(() => fail(new Error('timeout')), timeout + 500);
    const fail = (e) => { if (done) return; done = true; clearTimeout(t); try { c.end(true); } catch (x) {} reject(e); };
    c.once('connect', () => { if (done) return; done = true; clearTimeout(t); resolve(c); });
    c.once('error', fail); c.once('close', () => fail(new Error('closed')));
  });
}

function makeWrapper(send) {
  const w = { open: true, onmessage: null, onclose: null, last: Date.now(), lastSnap: 0 };
  w.send = (m) => send(m, w);
  w.fireClose = () => { if (!w.open) return; w.open = false; w.onclose && w.onclose(); };
  return w;
}

/** Hôte : écoute les invités sur tous les brokers joignables. */
export async function createRelayHost(code, onConn) {
  const clients = [];
  await Promise.all(RELAY_URLS.map((u) => connectBroker(u).then((c) => clients.push(c)).catch(() => {})));
  if (!clients.length) throw new Error('Relais injoignable');
  const guests = new Map(); // cid -> wrapper
  for (const c of clients) {
    c.subscribe(topic(code) + '/h');
    c.on('message', (tp, payload) => {
      let d; try { d = JSON.parse(payload.toString()); } catch (e) { return; }
      if (!d || !d.c) return;
      let w = guests.get(d.c);
      if (!w) {
        w = makeWrapper((m, ww) => {
          // les snapshots sont limités à ~10 Hz sur le relais
          if (m && m.t === 's') { const n = Date.now(); if (n - ww.lastSnap < 95) return; ww.lastSnap = n; }
          try { ww.via.publish(topic(code) + '/g/' + d.c, JSON.stringify(m)); } catch (e) {}
        });
        w.via = c; w.close = () => { try { w.via.publish(topic(code) + '/g/' + d.c, JSON.stringify({ t: '__close' })); } catch (e) {} guests.delete(d.c); w.fireClose(); };
        guests.set(d.c, w); onConn(w);
      }
      w.via = c; w.last = Date.now();
      if (d.m && d.m.t === '__hi') { w.send({ t: '__ok' }); return; }
      if (d.m && w.onmessage) w.onmessage(d.m);
    });
  }
  const sweep = setInterval(() => { const n = Date.now(); for (const [cid, w] of guests) if (n - w.last > 14000) { guests.delete(cid); w.fireClose(); } }, 3000);
  return { close() { clearInterval(sweep); for (const w of [...guests.values()]) w.close(); for (const c of clients) try { c.end(true); } catch (e) {} } };
}

/** Invité : se connecte au premier broker joignable. Rejette si aucun hôte ne répond. */
export async function joinRelay(code) {
  let c = null;
  for (const u of RELAY_URLS) { try { c = await connectBroker(u); break; } catch (e) { /* suivant */ } }
  if (!c) throw new Error('Relais injoignable (réseau bloqué ?)');
  const cid = rid();
  await new Promise((res, rej) => c.subscribe(topic(code) + '/g/' + cid, (err) => (err ? rej(err) : res())));
  const w = makeWrapper((m) => { try { c.publish(topic(code) + '/h', JSON.stringify({ c: cid, m })); } catch (e) {} });
  w.close = () => { try { c.publish(topic(code) + '/h', JSON.stringify({ c: cid, m: { t: 'leave' } })); } catch (e) {} setTimeout(() => { try { c.end(true); } catch (e) {} }, 200); w.open = false; clearInterval(w.watch); };
  return new Promise((resolve, reject) => {
    let ok = false;
    const timer = setTimeout(() => { if (!ok) { try { c.end(true); } catch (e) {} reject(new Error('Aucune partie avec ce code (ou hôte hors ligne)')); } }, 7000);
    c.on('message', (tp, payload) => {
      let m; try { m = JSON.parse(payload.toString()); } catch (e) { return; }
      w.last = Date.now();
      if (m.t === '__ok') { if (!ok) { ok = true; clearTimeout(timer); resolve(w); } return; }
      if (m.t === '__close') { w.fireClose(); return; }
      w.onmessage && w.onmessage(m);
    });
    c.on('close', () => { if (ok) w.fireClose(); });
    w.watch = setInterval(() => { if (ok && w.open && Date.now() - w.last > 14000) w.fireClose(); }, 3000);
    w.send({ t: '__hi' });
    const retry = setInterval(() => { if (ok) clearInterval(retry); else w.send({ t: '__hi' }); }, 1500);
  });
}
