// Client de jeu (utilisé par TOUS les joueurs, y compris l'hôte) :
// reçoit les snapshots, prédit son propre déplacement, lisse les autres entités, gère les effets.
import { CFG } from './config.js';
import { World } from './world.js';

export class GameClient {
  constructor(send) {
    this.send = send;          // (msg) => envoie à l'hôte
    this.hooks = {};           // onLobby, onStart, onEnd, onError, onBanner, onSfx, onKill, onFlash
    this.id = null; this.code = ''; this.lobby = [];
    this.reset();
  }

  reset() {
    this.world = null; this.started = false;
    this.phase = 0; this.tl = 0; this.zoneR = 480; this.aliveCount = 0; this.storm = 0;
    this.me = { x: 0, y: 0, ax: 0, ay: 0, init: false, hp: 100, al: 1, cur: 0, ws: [0], ar: 0, mk: 0, aw: 0, pt: 0, rp: 0, rt: 0, cd: 0, sl: 0, kl: 0, hid: 0, inv: 0, moving: false, anim: 0, fx: 0, fy: 1 };
    this.players = new Map(); this.spiders = new Map();
    this.crates = []; this.hazards = []; this.projs = []; this.markers = [];
    this.roster = new Map(); this.names = new Map(); this.cols = new Map();
    this.particles = []; this.texts = []; this.flash = 0; this.flashCol = '#fff'; this.shake = 0;
    this.cam = { x: 0, y: 0, init: false }; this.camSnap = null; this.spec = null;
    this.ping = 0; this.sentAt = 0; this.pingAt = 0;
    this.cnt = { pc: 0, rc: 0, wc: 0, sc: 0 }; this.lastSend = { mx: 9, my: 9, a: 0, u: 0, t: 0 };
    this.result = null; this.time = 0; this.hurtFlash = 0; this.lastHp = 100;
  }

  hello(name) { this.send({ t: 'hello', name }); }

  onMessage(m) {
    switch (m.t) {
      case 'welcome': this.id = m.id; this.code = m.code; break;
      case 'lobby': this.lobby = m.players; this.code = m.code || this.code; this.started = false; this.hooks.onLobby && this.hooks.onLobby(m); break;
      case 'start': this.startGame(m); break;
      case 's': this.onSnap(m); break;
      case 'end': this.result = m.result; this.hooks.onEnd && this.hooks.onEnd(m.result); break;
      case 'pong': this.ping = Math.round(performance.now() - m.ts); break;
      case 'err': this.hooks.onError && this.hooks.onError(m.m, !!m.fatal); break;
    }
  }

  startGame(m) {
    this.reset();
    this.world = new World(m.seed, m.isl);
    if (m.ck !== undefined && this.world.checksum !== m.ck) this.hooks.onError && this.hooks.onError('Carte différente de celle de l\'hôte (navigateurs incompatibles ?)', false);
    for (const p of m.players) { this.names.set(p.id, p.name); this.cols.set(p.id, p.col); }
    this.lootTime = m.lootTime; this.started = true;
    this.hooks.onStart && this.hooks.onStart(m);
  }

  onSnap(s) {
    if (!this.started) return;
    this.phase = s.ph; this.tl = s.tl; this.zoneR = s.sr; this.aliveCount = s.al; this.storm = s.st;
    const me = this.me; const prevHp = me.hp;
    Object.assign(me, s.me);
    if (me.hp < prevHp - 1) { this.hurtFlash = 0.25; this.shake = Math.min(3, (prevHp - me.hp) / 8); }
    this.markers = s.mk; this.crates = s.cr; this.hazards = s.hz; this.projs = s.pr;
    this.roster.clear(); for (const r of s.ro) this.roster.set(r[0], { alive: r[1], kills: r[2] });
    this.spec = s.spec;
    // joueurs
    const seen = new Set();
    for (const e of s.pl) {
      const [id, x, y, fx, fy, hp, wk, fl] = e; seen.add(id);
      let p = this.players.get(id);
      if (!p) { p = { id, x, y, tx: x, ty: y, anim: 0, moving: false, fx, fy }; this.players.set(id, p); }
      p.tx = x; p.ty = y; p.fx = fx; p.fy = fy; p.hp = hp; p.wk = wk; p.fl = fl;
      if (id === this.id) {
        me.ax = x; me.ay = y; if (!me.moving) { me.fx = fx; me.fy = fy; }
        const err = Math.hypot(me.x - x, me.y - y);
        if (!me.init || err > 36) { me.x = x; me.y = y; me.init = true; me.snapped = true; this.cam.init = false; }
        else if (!me.moving || err > 10) { me.x += (x - me.x) * (me.moving ? 0.3 : 0.5); me.y += (y - me.y) * (me.moving ? 0.3 : 0.5); }
      }
    }
    for (const id of [...this.players.keys()]) if (!seen.has(id)) this.players.delete(id);
    const seenS = new Set();
    for (const e of s.sp) {
      const [id, x, y, hp, em, fl] = e; seenS.add(id);
      let sp = this.spiders.get(id);
      if (!sp) { sp = { id, x, y, tx: x, ty: y, anim: Math.random() * 6, moving: false }; this.spiders.set(id, sp); }
      sp.tx = x; sp.ty = y; sp.hp = hp; sp.em = em; sp.fl = fl;
    }
    for (const id of [...this.spiders.keys()]) if (!seenS.has(id)) this.spiders.delete(id);
    this.camSnap = s.cam;
    for (const ev of s.ev) this.handleEvent(ev);
  }

  handleEvent(ev) {
    const h = this.hooks;
    switch (ev[0]) {
      case 'bn': h.onBanner && h.onBanner(ev[1], ev[2]); break;
      case 'sfx': h.onSfx && h.onSfx(ev[1], ev[2], ev[3]); break;
      case 'kf': h.onKill && h.onKill(ev[1], ev[2]); break;
      case 'tx': this.texts.push({ x: ev[1], y: ev[2], s: ev[3], col: ev[4], life: 1.3 }); break;
      case 'fl':
        if (ev[1] === 'tp') { this.flash = 1; this.flashCol = '#ffffff'; }
        else if (ev[1] === 'zap') { const d = Math.hypot(ev[2] - this.me.x, ev[3] - this.me.y); this.flash = Math.max(this.flash, d < 140 ? 0.8 : 0.35); this.flashCol = '#fffbd0'; this.shake = Math.max(this.shake, d < 60 ? 3 : 1); }
        break;
      case 'hit': {
        const [, x, y, kind] = ev;
        const col = { melee: '#ff5a4a', arrow: '#ff5a4a', spider: '#7bd34a', gas: '#8fd14f', tide: '#6ab7ff', bolt: '#ffe45a' }[kind] || '#fff';
        const n = kind === 'gas' || kind === 'tide' ? 3 : 7;
        for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = 20 + Math.random() * 40; this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 10, life: 0.35 + Math.random() * 0.3, col }); }
        h.onSfx && h.onSfx('hit_' + kind, x, y);
        if (kind === 'bolt') this.flash = Math.max(this.flash, 0.5);
        break;
      }
    }
  }

  /** Une caisse est-elle à portée d'ouverture ? */
  nearCrate() {
    for (const c of this.crates) { const dx = c[1] - this.me.x, dy = c[2] - this.me.y; if (dx * dx + dy * dy < 15 * 15) return c; }
    return null;
  }

  /** Appelé à chaque frame. inp = {mx,my,a} ; renvoie rien. */
  update(dt, inp) {
    this.time += dt;
    const me = this.me;
    const k = 1 - Math.exp(-dt * 16);
    if (this.world && me.init) {
      // prédiction locale
      me.moving = false;
      const opening = !!inp.u && this.nearCrate();
      const canMove = me.al && this.phase !== 1 && this.phase !== 3 && !opening;
      if (canMove && (inp.mx || inp.my)) {
        const l = Math.hypot(inp.mx, inp.my); const sp = CFG.SPEED * (me.sl ? 0.6 : 1) * Math.min(1, l);
        const [nx, ny] = this.world.move(me.x, me.y, (inp.mx / l) * sp * dt, (inp.my / l) * sp * dt, CFG.PL_R);
        me.moving = Math.abs(nx - me.x) + Math.abs(ny - me.y) > 0.01;
        if (l > 0.2) { me.fx = inp.mx / l; me.fy = inp.my / l; }
        me.x = nx; me.y = ny;
      }
      const mp = this.players.get(this.id);
      if (mp) { mp.x = me.x; mp.y = me.y; }
      me.anim += me.moving ? dt * 9 : 0;
    }
    for (const [id, p] of this.players) {
      if (id === this.id) { p.moving = me.moving; p.anim = me.anim; continue; }
      const ox = p.x, oy = p.y;
      p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
      p.moving = Math.abs(p.x - ox) + Math.abs(p.y - oy) > 0.05;
      if (p.moving) p.anim += dt * 9;
    }
    for (const sp of this.spiders.values()) {
      const ox = sp.x, oy = sp.y;
      sp.x += (sp.tx - sp.x) * k; sp.y += (sp.ty - sp.y) * k;
      sp.moving = Math.abs(sp.x - ox) + Math.abs(sp.y - oy) > 0.05;
      sp.anim += dt * (sp.moving ? 14 : 3);
    }
    // projectiles : extrapolation
    for (const p of this.projs) { p[0] += p[2] * dt; p[1] += p[3] * dt; }
    // caméra
    let tx = me.x, ty = me.y;
    if (!me.al && this.camSnap) { tx = this.camSnap[0]; ty = this.camSnap[1]; const sp = this.players.get(this.spec); if (sp) { tx = sp.x; ty = sp.y; } }
    if (!this.cam.init) { this.cam.x = tx; this.cam.y = ty; this.cam.init = true; }
    else if (me.al) { this.cam.x = tx; this.cam.y = ty; }
    else { const kc = 1 - Math.exp(-dt * 10); this.cam.x += (tx - this.cam.x) * kc; this.cam.y += (ty - this.cam.y) * kc; }
    // effets
    for (let i = this.particles.length - 1; i >= 0; i--) { const p = this.particles[i]; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; if (p.life <= 0) this.particles.splice(i, 1); }
    for (let i = this.texts.length - 1; i >= 0; i--) { const t = this.texts[i]; t.life -= dt; t.y -= 14 * dt; if (t.life <= 0) this.texts.splice(i, 1); }
    this.flash = Math.max(0, this.flash - dt * 2.2); this.hurtFlash = Math.max(0, this.hurtFlash - dt); this.shake = Math.max(0, this.shake - dt * 8);

    // envoi des entrées (~20 Hz, ou sur changement)
    if (this.started) {
      const now = performance.now(); const ls = this.lastSend;
      const mx = Math.round(inp.mx * 100) / 100, my = Math.round(inp.my * 100) / 100, a = inp.a ? 1 : 0, u = inp.u ? 1 : 0;
      const changed = mx !== ls.mx || my !== ls.my || a !== ls.a || u !== ls.u || inp.pc !== this.cnt.pc || inp.rc !== this.cnt.rc || inp.wc !== this.cnt.wc || inp.sc !== this.cnt.sc;
      if ((changed && now - ls.t >= 45) || now - ls.t >= 250) {
        this.send({ t: 'in', mx, my, a, u, pc: inp.pc, rc: inp.rc, wc: inp.wc, sc: inp.sc });
        Object.assign(this.cnt, { pc: inp.pc, rc: inp.rc, wc: inp.wc, sc: inp.sc });
        ls.mx = mx; ls.my = my; ls.a = a; ls.u = u; ls.t = now;
      }
    }
    const nowp = performance.now();
    if (nowp - this.pingAt > 2000) { this.pingAt = nowp; this.send({ t: 'ping', ts: nowp }); }
  }
}
