// Contrôleur côté hôte : salon, connexions, boucle de simulation, diffusion des snapshots.
import { CFG, PLAYER_COLORS } from './config.js';
import { World, islandPositions } from './world.js';
import { Sim } from './sim.js';

export class Host {
  /** @param localClient objet avec onMessage(msg) : le joueur de l'hôte (id 0) */
  constructor(code, localName, localClient, peerApi) {
    this.code = code; this.peerApi = peerApi; this.local = localClient;
    this.roster = new Map();     // id -> {id,name,col,conn}
    this.nextId = 1;
    this.state = 'lobby';        // lobby | playing | ended
    this.sim = null; this.timer = null; this.acc = 0; this.last = 0; this.snapCount = 0;
    this.roster.set(0, { id: 0, name: localName, col: PLAYER_COLORS[0], conn: null });
    this.extras = [];
    if (peerApi) peerApi.onConnection((conn) => this.onConn(conn));
  }

  // ----- Envoi -----
  sendTo(id, msg) {
    if (id === 0) { this.local.onMessage(msg); return; }
    const r = this.roster.get(id); if (r && r.conn) r.conn.send(msg);
  }
  broadcast(msg) { for (const id of this.roster.keys()) this.sendTo(id, msg); }
  publicRoster() { return [...this.roster.values()].map(r => ({ id: r.id, name: r.name, col: r.col })); }
  sendLobby() { this.broadcast({ t: 'lobby', code: this.code, players: this.publicRoster(), min: CFG.MIN_PLAYERS }); }

  // ----- Connexions -----
  onConn(conn) {
    let id = null;
    const timeout = setTimeout(() => { if (id === null) conn.close(); }, 8000);
    conn.onmessage = (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello' && id === null) {
        clearTimeout(timeout);
        if (this.state !== 'lobby') { conn.send({ t: 'err', m: 'La partie a déjà commencé' }); setTimeout(() => conn.close(), 300); return; }
        if (this.roster.size >= CFG.MAX_PLAYERS) { conn.send({ t: 'err', m: 'La partie est pleine (8 joueurs max)' }); setTimeout(() => conn.close(), 300); return; }
        id = this.nextId++;
        const used = new Set([...this.roster.values()].map(r => r.col));
        const col = PLAYER_COLORS.find(c => !used.has(c)) || PLAYER_COLORS[id % 8];
        let name = String(m.name || 'Joueur').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 10) || 'Joueur';
        this.roster.set(id, { id, name, col, conn });
        conn.send({ t: 'welcome', id, code: this.code });
        this.sendLobby();
      } else if (id !== null) this.onClientMsg(id, m);
    };
    conn.onclose = () => { clearTimeout(timeout); if (id !== null) this.removePlayer(id); };
  }

  onClientMsg(id, m) {
    if (m.t === 'in') { if (this.sim) this.sim.setInput(id, m); }
    else if (m.t === 'ping') this.sendTo(id, { t: 'pong', ts: m.ts });
    else if (m.t === 'leave') this.removePlayer(id);
  }

  removePlayer(id) {
    const r = this.roster.get(id); if (!r) return;
    if (r.conn) r.conn.close();
    if (this.state === 'playing' && this.sim) { this.sim.removePlayer(id); this.roster.delete(id); }
    else { this.roster.delete(id); if (this.state === 'lobby') this.sendLobby(); }
  }

  // ----- Partie -----
  canStart() { return this.state === 'lobby' && this.roster.size >= CFG.MIN_PLAYERS; }

  start() {
    if (!this.canStart()) return false;
    const list = this.publicRoster();
    const seed = (Math.random() * 0x7fffffff) | 0;
    const isl = islandPositions(list.length);
    const world = new World(seed, isl);
    this.sim = new Sim(world, list);
    this.state = 'playing';
    this.broadcast({ t: 'start', seed, isl, ck: world.checksum, players: list, lootTime: CFG.LOOT_TIME, tpTime: CFG.TP_TIME });
    this.last = performance.now(); this.acc = 0; this.snapCount = 0; this.endSent = false;
    this.timer = setInterval(() => this.loop(), 1000 / CFG.TICK / 1.5);
    return true;
  }

  loop() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.last) / 1000); this.last = now;
    const dt = 1 / CFG.TICK; let steps = 0;
    while (this.acc >= dt && steps < 6) {
      this.acc -= dt; steps++;
      this.sim.step(dt);
      if (++this.snapCount % CFG.SNAP_EVERY === 0) {
        for (const [id] of this.roster) { const p = this.sim.players.get(id); if (p) this.sendTo(id, this.sim.snapshot(p)); }
      }
    }
    if (steps === 6) this.acc = 0;
    if (this.sim.phase === 'over' && this.sim.overT > 3.2 && !this.endSent) {
      this.endSent = true;
      this.broadcast({ t: 'end', result: this.sim.result });
    }
  }

  backToLobby() {
    if (this.state === 'lobby') return;
    clearInterval(this.timer); this.timer = null; this.sim = null; this.state = 'lobby';
    // retire les joueurs déconnectés pendant la partie (déjà fait) et renvoie le salon
    this.sendLobby();
  }

  stopAll() {
    clearInterval(this.timer); this.timer = null;
    this.broadcast({ t: 'err', m: "L'hôte a quitté la partie", fatal: true });
    for (const r of this.roster.values()) if (r.conn) r.conn.close();
    if (this.peerApi) this.peerApi.close();
    for (const e of this.extras) try { e.close(); } catch (x) {}
  }
}
