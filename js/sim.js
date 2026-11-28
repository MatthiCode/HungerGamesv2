// Simulation autoritaire (tourne uniquement chez l'hôte). Aucun accès au DOM.
import { CFG } from './config.js';
import { T, mulberry32 } from './world.js';

export const WEAPONS = ['fist', 'sword', 'spear', 'bow'];
const WSTAT = {
  fist:  { dmg: 6,  range: 15, arc: 1.9, cd: 0.40 },
  sword: { dmg: 18, range: 21, arc: 1.9, cd: 0.45 },
  spear: { dmg: 26, range: 31, arc: 0.9, cd: 0.85 },
  bow:   { dmg: 22, range: 0,  arc: 0,   cd: 0.75 },
};
const ARMOR_RED = [0, 0.25, 0.5];
const LOOT = [
  [16, { k: 'pot' }], [12, { k: 'arw', n: 6 }], [8, { k: 'sword' }], [7, { k: 'spear' }], [7, { k: 'bow' }],
  [10, { k: 'ar1' }], [3, { k: 'ar2' }], [11, { k: 'mask' }], [7, { k: 'rep' }],
];
const ITEM_LABEL = { sword: 'EPEE', spear: 'LANCE', bow: 'ARC', arw: 'FLECHES', ar1: 'ARMURE CUIR', ar2: 'ARMURE FER', mask: 'MASQUE', pot: 'SOIN', rep: 'REPULSIF' };
const SPIDER_R = 3;
const REACH = 15; // distance max pour ouvrir une caisse
const PH = { loot: 0, tp: 1, arena: 2, over: 3 };

const ang = (x, y) => Math.atan2(y, x);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };

export class Sim {
  constructor(world, roster) {
    this.w = world;
    this.rng = mulberry32((world.seed ^ 0x9e3779b9) >>> 0);
    this.phase = 'loot';
    this.lootLeft = CFG.LOOT_TIME;
    this.tpLeft = CFG.TP_TIME;
    this.t = 0;            // temps écoulé dans l'arène
    this.tick = 0;
    this.overT = 0;
    this.nid = 1;
    this.players = new Map();
    this.crates = []; this.spiders = []; this.hazards = []; this.projs = [];
    this.storm = 0; this.stormNext = 0;
    this.evT = 12; this.lastEv = '';
    this.zoneR = world.arena.zoneR; this.tideAnnounced = false;
    this.result = null;
    this.startCount = roster.length;

    roster.forEach((r, i) => {
      const isl = world.islands[i];
      this.players.set(r.id, {
        id: r.id, name: r.name, col: r.col, island: i,
        x: isl.px, y: isl.py, fx: 0, fy: 1, hp: CFG.MAXHP, alive: true,
        weps: ['fist'], cur: 0, armor: 0, mask: 0, arrows: 0, pot: 0, rep: 0, repelT: 0,
        atkCd: 0, swing: 0, hideCd: 0, hidden: false, inv: 0, slow: 0, flash: 0, cough: 0,
        kills: 0, place: 0, inp: { mx: 0, my: 0, a: 0 }, seen: { pc: 0, rc: 0, wc: 0, sc: 0 },
        openId: null, openT: 0, lastIn: 0, evq: [], spec: null, camx: isl.px, camy: isl.py,
      });
    });
    this.populateIslands();
  }

  // ---------- Outils ----------
  rand() { return this.rng(); }
  rr(a, b) { return a + this.rng() * (b - a); }
  pick(arr) { return arr[Math.floor(this.rng() * arr.length)]; }
  alive() { const out = []; for (const p of this.players.values()) if (p.alive) out.push(p); return out; }

  rollLoot() {
    let tot = 0; for (const [w] of LOOT) tot += w;
    let r = this.rng() * tot;
    for (const [w, it] of LOOT) { if ((r -= w) <= 0) return { ...it }; }
    return { k: 'pot' };
  }

  emit(ev, x = null, y = null, only = null) {
    for (const p of this.players.values()) {
      if (only !== null) { if (p.id === only) p.evq.push(ev); continue; }
      if (x !== null) { const dx = x - p.camx, dy = y - p.camy; if (dx * dx + dy * dy > CFG.VIEW_R * CFG.VIEW_R) continue; }
      p.evq.push(ev);
    }
  }
  banner(kind, text) { this.emit(['bn', kind, text]); }

  // ---------- Caisses ----------
  placeCrates(region, n, minDistTiles, loots) {
    const free = this.w.free[region]; const S = CFG.TILE; const placed = [];
    let guard = 0;
    while (placed.length < n && guard++ < 600) {
      const i = this.pick(free);
      const [x, y] = this.w.tileCenter(i);
      if (this.w.isBush(x, y)) continue; // les caisses restent visibles
      const reg = this.w.regions[region];
      const dc = Math.hypot(x - reg.px, y - reg.py);
      if (dc < reg.clear * S + 8 && region !== 0) continue;
      if (placed.some(c => Math.hypot(c.x - x, c.y - y) < minDistTiles * S)) continue;
      const c = { id: this.nid++, x, y, loot: [loots[placed.length] || this.rollLoot()], rare: false, time: CFG.OPEN_TIME, prog: 0 };
      placed.push(c); this.crates.push(c);
    }
  }
  populateIslands() {
    const weaponK = () => this.pick(['sword', 'spear', 'bow']);
    this.w.islands.forEach((_, i) => {
      const forced = [{ k: weaponK() }, { k: 'ar1' }, { k: 'mask' }, { k: 'pot' }, { k: 'rep' }];
      this.placeCrates(i + 1, 13, 3.2, forced);
    });
    // Arène : caisses réparties (les plus riches sont au centre)
    const forcedA = [{ k: 'ar2' }, { k: 'spear' }, { k: 'bow' }, { k: 'mask' }, { k: 'sword' }, { k: 'pot' }];
    this.placeCrates(0, 22, 6, forcedA);
  }

  giveItem(p, it) {
    const n = it.n || 0;
    switch (it.k) {
      case 'sword': case 'spear': case 'bow': {
        if (p.weps.includes(it.k)) { if (it.k === 'bow') { p.arrows += 6; return 'FLECHES +6'; } p.pot = Math.min(5, p.pot + 1); return 'SOIN'; }
        p.weps.push(it.k); p.cur = p.weps.length - 1;
        if (it.k === 'bow') { p.arrows += 6; return 'ARC +6'; }
        return ITEM_LABEL[it.k];
      }
      case 'arw': p.arrows += n || 6; return 'FLECHES +' + (n || 6);
      case 'ar1': if (p.armor >= 1) { p.pot = Math.min(5, p.pot + 1); return 'SOIN'; } p.armor = 1; return ITEM_LABEL.ar1;
      case 'ar2': if (p.armor >= 2) { p.pot = Math.min(5, p.pot + 1); return 'SOIN'; } p.armor = 2; return ITEM_LABEL.ar2;
      case 'mask': { const s = n || 25; p.mask = Math.min(90, p.mask + s); return 'MASQUE +' + Math.round(s) + 'S'; }
      case 'pot': p.pot = Math.min(5, p.pot + (n || 1)); return 'SOIN' + (n > 1 ? ' x' + n : '');
      case 'rep': p.rep = Math.min(4, p.rep + 1); return ITEM_LABEL.rep;
    }
    return '?';
  }

  openCrate(p, c) {
    const labels = c.loot.map(it => this.giveItem(p, it));
    this.crates.splice(this.crates.indexOf(c), 1);
    this.emit(['sfx', 'pick', c.x, c.y], c.x, c.y);
    this.emit(['tx', p.x, p.y - 10, labels.join(' + '), 'gold'], null, null, p.id);
  }

  dropBag(p) {
    const loot = [];
    for (const w of p.weps) if (w !== 'fist') loot.push({ k: w });
    if (p.armor) loot.push({ k: 'ar' + p.armor });
    if (p.mask > 4) loot.push({ k: 'mask', n: Math.round(p.mask) });
    if (p.pot) loot.push({ k: 'pot', n: p.pot });
    if (p.arrows) loot.push({ k: 'arw', n: p.arrows });
    if (!loot.length) return;
    this.crates.push({ id: this.nid++, x: p.x, y: p.y, loot, rare: false, bag: true, time: CFG.OPEN_TIME / 2, prog: 0 });
  }

  // ---------- Dégâts ----------
  hurt(t, dmg, srcId, kind, quiet) {
    if (!t.alive || t.inv > 0) return;
    if (kind !== 'gas' && kind !== 'tide') dmg *= 1 - ARMOR_RED[t.armor];
    t.hp -= dmg; t.flash = 0.18; t.openT = 0; t.openId = null;
    if (!quiet) this.emit(['hit', t.x, t.y, kind], t.x, t.y);
    if (t.hp <= 0) this.kill(t, srcId, kind);
  }

  kill(p, srcId, kind) {
    p.alive = false; p.hp = 0; p.hidden = false;
    p.place = this.alive().length + 1;
    this.dropBag(p);
    const killer = srcId != null ? this.players.get(srcId) : null;
    if (killer && killer !== p) killer.kills++;
    const why = {
      melee: killer ? 'éliminé par ' + killer.name : 'éliminé',
      arrow: killer ? 'touché par une flèche de ' + killer.name : 'touché par une flèche',
      spider: 'dévoré par une araignée', bolt: 'foudroyé', gas: 'asphyxié par la fumée', tide: 'emporté par la marée',
      quit: 'a quitté la partie',
    }[kind] || 'éliminé';
    this.emit(['kf', p.name, why]);
    this.emit(['sfx', 'die', p.x, p.y], p.x, p.y);
    p.spec = killer && killer.alive ? killer.id : null;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.alive) this.kill(p, null, 'quit');
    this.players.delete(id);
  }

  setInput(id, m) {
    const p = this.players.get(id); if (!p) return;
    p.lastIn = this.tick;
    let mx = +m.mx || 0, my = +m.my || 0;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    p.inp.mx = mx; p.inp.my = my; p.inp.a = m.a ? 1 : 0; p.inp.u = m.u ? 1 : 0;
    p.inp.pc = m.pc | 0; p.inp.rc = m.rc | 0; p.inp.wc = m.wc | 0; p.inp.sc = m.sc | 0;
  }

  // ---------- Boucle ----------
  step(dt) {
    this.tick++;
    if (this.phase === 'loot') {
      this.lootLeft -= dt;
      if (this.lootLeft <= 0) {
        this.phase = 'tp'; this.tpLeft = CFG.TP_TIME;
        this.banner('tp', '🌀 TÉLÉPORTATION IMMINENTE !');
        this.emit(['sfx', 'tp']);
      }
    } else if (this.phase === 'tp') {
      this.tpLeft -= dt;
      if (this.tpLeft <= 0) this.teleportAll();
    } else if (this.phase === 'arena') {
      this.t += dt;
      this.updateZone(dt);
      this.updateEvents(dt);
    } else if (this.phase === 'over') {
      this.overT += dt;
    }

    for (const c of this.crates) c.prog = 0;
    for (const p of this.players.values()) this.updatePlayer(p, dt);
    if (this.phase === 'arena' || this.phase === 'over') {
      this.updateSpiders(dt);
      this.updateHazards(dt);
      this.updateProjectiles(dt);
    }
    // caméra / spectateurs
    for (const p of this.players.values()) this.updateCam(p);
    this.checkEnd();
  }

  updateCam(p) {
    if (p.alive) { p.camx = p.x; p.camy = p.y; return; }
    let t = p.spec !== null ? this.players.get(p.spec) : null;
    if (!t || !t.alive) {
      const al = this.alive(); t = al.length ? al[0] : null; p.spec = t ? t.id : null;
    }
    if (t) { p.camx = t.x; p.camy = t.y; }
  }

  teleportAll() {
    const al = this.alive();
    const a = this.w.arena;
    // ordre aléatoire pour mélanger les voisins
    for (let i = al.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [al[i], al[j]] = [al[j], al[i]]; }
    const free = this.w.free[0]; const S = CFG.TILE;
    al.forEach((p, i) => {
      const a0 = (i / al.length) * Math.PI * 2 + this.rr(-0.2, 0.2);
      const tx = a.px + Math.cos(a0) * a.R * 0.6 * S, ty = a.py + Math.sin(a0) * a.R * 0.6 * S;
      let best = free[0], bd = 1e18;
      for (const ti of free) { const [x, y] = this.w.tileCenter(ti); const d = (x - tx) ** 2 + (y - ty) ** 2; if (d < bd) { bd = d; best = ti; } }
      [p.x, p.y] = this.w.tileCenter(best);
      p.inv = 3; p.hidden = false; p.hideCd = 0;
    });
    this.phase = 'arena'; this.t = 0; this.evT = 14;
    this.banner('go', '⚔️ COMBAT ! Sois le dernier survivant');
    this.emit(['sfx', 'tp']); this.emit(['fl', 'tp']);
  }

  updateZone(dt) {
    const a = this.w.arena;
    const start = 40;
    if (this.t > start) {
      if (!this.tideAnnounced) { this.tideAnnounced = true; this.banner('tide', '🌊 LA MARÉE MONTE ! Reste au centre de l\'île'); this.emit(['sfx', 'tide']); }
      const minR = this.t > 260 ? 24 : 56;
      this.zoneR = Math.max(minR, this.zoneR - 3.1 * dt);
    }
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - a.px, p.y - a.py);
      if (d > this.zoneR) {
        this.hurt(p, 7 * dt, null, 'tide', true);
        if ((p.cough -= dt) <= 0) { p.cough = 0.9; this.emit(['hit', p.x, p.y, 'tide'], p.x, p.y); }
      }
    }
  }

  // ---------- Joueurs ----------
  updatePlayer(p, dt) {
    if (!p.alive) {
      // spectateur : changer de cible
      if (p.inp.sc !== p.seen.sc) { p.seen.sc = p.inp.sc; const al = this.alive(); if (al.length) { const i = al.findIndex(q => q.id === p.spec); p.spec = al[(i + 1) % al.length].id; } }
      return;
    }
    if (this.tick - p.lastIn > CFG.TICK * 2) { p.inp.mx = 0; p.inp.my = 0; p.inp.a = 0; p.inp.u = 0; }
    p.atkCd = Math.max(0, p.atkCd - dt); p.swing = Math.max(0, p.swing - dt);
    p.hideCd = Math.max(0, p.hideCd - dt); p.inv = Math.max(0, p.inv - dt);
    p.slow = Math.max(0, p.slow - dt); p.flash = Math.max(0, p.flash - dt); p.repelT = Math.max(0, p.repelT - dt);

    // mouvement
    const frozen = this.phase === 'tp' || this.phase === 'over' || p.openId !== null;
    const { mx, my } = p.inp;
    if (!frozen && (mx || my)) {
      const sp = CFG.SPEED * (p.slow > 0 ? 0.6 : 1) * Math.min(1, Math.hypot(mx, my));
      const l = Math.hypot(mx, my) || 1;
      [p.x, p.y] = this.w.move(p.x, p.y, (mx / l) * sp * dt, (my / l) * sp * dt, CFG.PL_R);
      if (Math.hypot(mx, my) > 0.2) { p.fx = mx / l; p.fy = my / l; }
    }
    p.hidden = this.w.isBush(p.x, p.y) && p.hideCd <= 0;

    // ouverture des caisses : maintenir le bouton ~3 s à côté (le joueur est immobilisé et vulnérable)
    let near = null, nd = 1e9;
    for (const c of this.crates) { const d2 = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d2 < REACH * REACH && d2 < nd) { nd = d2; near = c; } }
    if (near && p.inp.u && this.phase !== 'tp' && this.phase !== 'over') {
      if (p.openId !== near.id) { p.openId = near.id; p.openT = 0; }
      p.openT += dt; near.prog = Math.max(near.prog, Math.min(1, p.openT / near.time));
      if (p.openT >= near.time) { this.openCrate(p, near); p.openId = null; p.openT = 0; p.inp.u = 0; }
    } else { p.openId = null; p.openT = 0; }

    // objets
    if (p.inp.pc !== p.seen.pc) {
      p.seen.pc = p.inp.pc;
      if (p.pot > 0 && p.hp < CFG.MAXHP) {
        p.pot--; p.hp = Math.min(CFG.MAXHP, p.hp + 45);
        this.emit(['sfx', 'heal', p.x, p.y], p.x, p.y);
        this.emit(['tx', p.x, p.y - 10, '+45', 'green'], p.x, p.y);
      }
    }
    if (p.inp.rc !== p.seen.rc) {
      p.seen.rc = p.inp.rc;
      if (p.rep > 0) { p.rep--; p.repelT = 20; this.emit(['sfx', 'spray', p.x, p.y], p.x, p.y); this.emit(['tx', p.x, p.y - 10, 'REPULSIF', 'blue'], null, null, p.id); }
    }
    if (p.inp.wc !== p.seen.wc) { p.seen.wc = p.inp.wc; p.cur = (p.cur + 1) % p.weps.length; }

    // attaque (uniquement dans l'arène)
    if (p.inp.a && p.atkCd <= 0 && this.phase === 'arena') this.attack(p);
  }

  attack(p) {
    const wk = p.weps[p.cur]; const st = WSTAT[wk];
    // visée assistée : cible la plus proche
    let target = null, td = 1e9;
    const reach = wk === 'bow' ? 150 : st.range * 1.5;
    const consider = (e, r) => {
      const dx = e.x - p.x, dy = e.y - p.y; const d = Math.hypot(dx, dy);
      if (d < reach + r && d < td) {
        // pour l'arc : cône ±40° ; pour le corps à corps : n'importe quel angle
        if (wk === 'bow' && angDiff(ang(dx, dy), ang(p.fx, p.fy)) > 0.7) return;
        target = e; td = d;
      }
    };
    for (const q of this.players.values()) if (q !== p && q.alive && !(q.hidden && Math.hypot(q.x - p.x, q.y - p.y) > 30)) consider(q, 4);
    for (const s of this.spiders) if (s.em <= 0) consider(s, 4);
    if (target) { const l = Math.hypot(target.x - p.x, target.y - p.y) || 1; p.fx = (target.x - p.x) / l; p.fy = (target.y - p.y) / l; }

    if (wk === 'bow') {
      if (p.arrows <= 0) { p.atkCd = 0.3; this.emit(['tx', p.x, p.y - 10, 'PLUS DE FLECHES', 'red'], null, null, p.id); return; }
      p.arrows--;
      this.projs.push({ x: p.x + p.fx * 6, y: p.y + p.fy * 6, vx: p.fx * 230, vy: p.fy * 230, life: 0.75, owner: p.id, dmg: st.dmg });
      this.emit(['sfx', 'bow', p.x, p.y], p.x, p.y);
    } else {
      const base = ang(p.fx, p.fy);
      let hit = false;
      const test = (e, r) => {
        const dx = e.x - p.x, dy = e.y - p.y; const d = Math.hypot(dx, dy);
        if (d > st.range + r) return false;
        return d < 7 || angDiff(ang(dx, dy), base) <= st.arc / 2;
      };
      for (const q of this.players.values()) {
        if (q === p || !q.alive) continue;
        if (q.hidden && Math.hypot(q.x - p.x, q.y - p.y) > 30) continue;
        if (test(q, 4)) { this.hurt(q, st.dmg, p.id, 'melee'); hit = true; }
      }
      for (let i = this.spiders.length - 1; i >= 0; i--) {
        const s = this.spiders[i]; if (s.em > 0) continue;
        if (test(s, 4)) { this.hitSpider(s, st.dmg, p); hit = true; }
      }
      this.emit(['sfx', hit ? 'slash2' : 'slash', p.x, p.y], p.x, p.y);
    }
    p.atkCd = st.cd; p.swing = 0.22; p.hideCd = 1.5; p.hidden = false;
    p.swingK = wk;
  }

  hitSpider(s, dmg, p) {
    s.hp -= dmg; s.flash = 0.15;
    this.emit(['hit', s.x, s.y, 'spider'], s.x, s.y);
    if (s.hp <= 0) {
      this.spiders.splice(this.spiders.indexOf(s), 1);
      this.emit(['sfx', 'spiderdie', s.x, s.y], s.x, s.y);
      if (p && p.alive && this.rand() < 0.18) { p.pot = Math.min(5, p.pot + 1); this.emit(['tx', p.x, p.y - 10, 'SOIN', 'gold'], null, null, p.id); }
    }
  }

  // ---------- Araignées ----------
  updateSpiders(dt) {
    const players = this.alive();
    for (const s of this.spiders) {
      s.flash = Math.max(0, s.flash - dt);
      if (s.em > 0) { s.em -= dt; continue; }
      s.cd = Math.max(0, s.cd - dt);
      let tgt = null, td = 1e9;
      for (const p of players) {
        if (p.repelT > 0 || p.inv > 0) continue;
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        const det = p.hidden ? 26 : 100;
        if (d < det && d < td) { td = d; tgt = p; }
      }
      let vx = 0, vy = 0, sp = 0;
      if (tgt) {
        const l = td || 1; vx = (tgt.x - s.x) / l; vy = (tgt.y - s.y) / l; sp = 48;
        if (td < 8 && s.cd <= 0) { s.cd = 0.9; this.hurt(tgt, 9, null, 'spider'); }
        if (td < 8) sp = 0;
      } else {
        s.wt -= dt;
        if (s.wt <= 0) { s.wt = this.rr(1, 2.5); const a = this.rr(0, Math.PI * 2); s.wvx = Math.cos(a); s.wvy = Math.sin(a); if (this.rand() < 0.3) { s.wvx = 0; s.wvy = 0; } }
        vx = s.wvx; vy = s.wvy; sp = 14;
      }
      if (sp) {
        const [nx, ny] = this.w.move(s.x, s.y, vx * sp * dt, vy * sp * dt, SPIDER_R);
        if (nx === s.x && ny === s.y && tgt) { // coincée : essaie de contourner
          const [ax, ay] = this.w.move(s.x, s.y, -vy * sp * dt, vx * sp * dt, SPIDER_R); s.x = ax; s.y = ay;
        } else { s.x = nx; s.y = ny; }
      }
      // reste dans la zone sinon noyée
      if (this.phase === 'arena' && Math.hypot(s.x - this.w.arena.px, s.y - this.w.arena.py) > this.zoneR + 20) s.hp -= 10 * dt;
    }
    for (let i = this.spiders.length - 1; i >= 0; i--) if (this.spiders[i].hp <= 0) this.spiders.splice(i, 1);
  }

  // ---------- Projectiles ----------
  updateProjectiles(dt) {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const a = this.projs[i];
      a.x += a.vx * dt; a.y += a.vy * dt; a.life -= dt;
      let dead = a.life <= 0 || this.w.blocked(a.x, a.y, 1);
      if (!dead) {
        for (const q of this.players.values()) {
          if (!q.alive || q.id === a.owner) continue;
          if ((q.x - a.x) ** 2 + (q.y - a.y) ** 2 < 36) { this.hurt(q, a.dmg, a.owner, 'arrow'); dead = true; break; }
        }
      }
      if (!dead) {
        for (const s of this.spiders) {
          if (s.em > 0) continue;
          if ((s.x - a.x) ** 2 + (s.y - a.y) ** 2 < 49) { this.hitSpider(s, a.dmg, this.players.get(a.owner)); dead = true; break; }
        }
      }
      if (dead) this.projs.splice(i, 1);
    }
  }

  // ---------- Événements aléatoires ----------
  randomSpot(margin = 30) {
    const a = this.w.arena; const free = this.w.free[0];
    for (let k = 0; k < 40; k++) {
      const [x, y] = this.w.tileCenter(this.pick(free));
      if (Math.hypot(x - a.px, y - a.py) < this.zoneR - margin) return [x, y];
    }
    return [a.px, a.py];
  }

  updateEvents(dt) {
    if (this.t < 2) return;
    this.evT -= dt;
    if (this.evT <= 0) {
      const kinds = [['smoke', 3], ['spiders', 3], ['storm', 2], ['drop', 2]].filter(([k]) => k !== this.lastEv);
      let tot = 0; for (const [, w] of kinds) tot += w;
      let r = this.rand() * tot, kind = kinds[0][0];
      for (const [k, w] of kinds) { if ((r -= w) <= 0) { kind = k; break; } }
      this.lastEv = kind;
      this.startEvent(kind);
      this.evT = this.rr(13, 21);
    }
    if (this.storm > 0) {
      this.storm -= dt; this.stormNext -= dt;
      if (this.stormNext <= 0) {
        this.stormNext = this.rr(0.4, 0.85);
        const al = this.alive(); let x, y;
        if (al.length && this.rand() < 0.55) { const p = this.pick(al); const a = this.rr(0, 6.28), d = this.rr(8, 70); x = p.x + Math.cos(a) * d; y = p.y + Math.sin(a) * d; }
        else [x, y] = this.randomSpot(10);
        this.hazards.push({ id: this.nid++, k: 1, x, y, warn: 1.1, life: 0 });
      }
    }
  }

  startEvent(kind) {
    const al = this.alive(); const n = al.length;
    if (kind === 'smoke') {
      this.banner('smoke', '☣️ FUMÉE TOXIQUE ! Fuis… ou mets ton masque');
      this.emit(['sfx', 'alarm']);
      const count = Math.min(5, 2 + Math.floor(n / 3));
      for (let i = 0; i < count; i++) {
        let x, y;
        if (i === 0 && n) { const p = this.pick(al); const a = this.rr(0, 6.28), d = this.rr(45, 95); x = p.x + Math.cos(a) * d; y = p.y + Math.sin(a) * d; }
        else [x, y] = this.randomSpot();
        const a = this.rr(0, 6.28), sp = this.rr(7, 13);
        this.hazards.push({ id: this.nid++, k: 0, x, y, r: this.rr(34, 50), warn: 2.5, life: this.rr(15, 21), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp });
      }
    } else if (kind === 'spiders') {
      this.banner('spider', '🕷️ LES ARAIGNÉES SORTENT DE TERRE !');
      this.emit(['sfx', 'spider']);
      const total = Math.min(40 - this.spiders.length, 5 + n * 2);
      const clusters = [this.randomSpot(), this.randomSpot(), this.randomSpot()];
      for (let i = 0; i < total; i++) {
        const c = clusters[i % clusters.length];
        let x = c[0], y = c[1];
        for (let k = 0; k < 8; k++) { const nx = c[0] + this.rr(-26, 26), ny = c[1] + this.rr(-26, 26); if (!this.w.blocked(nx, ny, SPIDER_R)) { x = nx; y = ny; break; } }
        this.spiders.push({ id: this.nid++, x, y, hp: 24, cd: 0.5, em: 1.2 + this.rand() * 0.6, flash: 0, wt: 0, wvx: 0, wvy: 0 });
      }
    } else if (kind === 'storm') {
      this.banner('storm', '⚡ ORAGE ! Évite les cercles rouges');
      this.emit(['sfx', 'thunder']);
      this.storm = 13; this.stormNext = 0.5;
    } else if (kind === 'drop') {
      this.banner('drop', '📦 RAVITAILLEMENT en approche ! Regarde la carte');
      this.emit(['sfx', 'alarm']);
      const [x, y] = this.randomSpot(60);
      this.hazards.push({ id: this.nid++, k: 2, x, y, warn: 5, life: 0 });
    }
  }

  updateHazards(dt) {
    const players = this.alive();
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (h.k === 0) { // fumée toxique
        if (h.warn > 0) { h.warn -= dt; continue; }
        h.life -= dt;
        h.x += h.vx * dt; h.y += h.vy * dt;
        const a = this.w.arena;
        if (Math.hypot(h.x - a.px, h.y - a.py) > this.zoneR - 10) { h.vx = -h.vx; h.vy = -h.vy; }
        if (this.rand() < dt * 0.4) { const an = this.rr(0, 6.28), sp = this.rr(7, 13); h.vx = Math.cos(an) * sp; h.vy = Math.sin(an) * sp; }
        for (const p of players) {
          if ((p.x - h.x) ** 2 + (p.y - h.y) ** 2 < h.r * h.r * 0.9) {
            if (p.mask > 0) p.mask = Math.max(0, p.mask - dt * 1.5);
            else {
              this.hurt(p, 8 * dt, null, 'gas', true);
              if ((p.cough -= dt) <= 0) { p.cough = 0.8; this.emit(['hit', p.x, p.y, 'gas'], p.x, p.y); }
            }
          }
        }
        if (h.life <= 0) this.hazards.splice(i, 1);
      } else if (h.k === 1) { // éclair
        if (h.warn > 0) {
          h.warn -= dt;
          if (h.warn <= 0) {
            h.life = 0.35;
            for (const p of players) if ((p.x - h.x) ** 2 + (p.y - h.y) ** 2 < 24 * 24) this.hurt(p, 42, null, 'bolt');
            for (const s of this.spiders) if ((s.x - h.x) ** 2 + (s.y - h.y) ** 2 < 24 * 24) s.hp = 0;
            this.emit(['sfx', 'zap', h.x, h.y], h.x, h.y); this.emit(['fl', 'zap', h.x, h.y], h.x, h.y);
          }
        } else { h.life -= dt; if (h.life <= 0) this.hazards.splice(i, 1); }
      } else if (h.k === 2) { // ravitaillement
        h.warn -= dt;
        if (h.warn <= 0) {
          const wk = this.pick(['sword', 'spear', 'bow']);
          this.crates.push({ id: this.nid++, x: h.x, y: h.y, rare: true, time: CFG.OPEN_TIME, prog: 0, loot: [{ k: 'ar2' }, { k: wk }, { k: 'pot', n: 2 }, { k: 'mask' }] });
          this.banner('drop', '📦 Le ravitaillement est tombé !');
          this.emit(['sfx', 'pick', h.x, h.y], h.x, h.y);
          this.hazards.splice(i, 1);
        }
      }
    }
  }

  // ---------- Fin de partie ----------
  checkEnd() {
    if (this.phase === 'over') return;
    const al = this.alive();
    // mode normal : fin quand il reste ≤ 1 joueur ; mode test solo : fin quand le joueur meurt
    if (this.startCount >= 2 ? al.length <= 1 : al.length === 0) this.finish(al);
  }
  finish(al) {
    this.phase = 'over'; this.overT = 0;
    const winner = al[0] || null;
    if (winner) winner.place = 1;
    const rank = [...this.players.values()]
      .map(p => ({ id: p.id, name: p.name, col: p.col, kills: p.kills, place: p.place || 1 }))
      .sort((a, b) => a.place - b.place || b.kills - a.kills);
    this.result = { winner: winner ? winner.id : null, rank };
    this.banner('win', winner ? '🏆 ' + winner.name + ' remporte la partie !' : 'Personne ne survit…');
    this.emit(['sfx', winner ? 'win' : 'die']);
  }

  // ---------- Snapshot pour un joueur ----------
  snapshot(p) {
    const R2 = CFG.VIEW_R * CFG.VIEW_R; const cx = p.camx, cy = p.camy;
    const near = (x, y) => { const dx = x - cx, dy = y - cy; return dx * dx + dy * dy < R2; };
    const r1 = v => Math.round(v * 10) / 10;
    const pl = [];
    for (const q of this.players.values()) {
      if (!q.alive || !near(q.x, q.y)) continue;
      if (q.id !== p.id && q.hidden && p.alive && Math.hypot(q.x - p.x, q.y - p.y) > 28) continue;
      let fl = 1;
      if (q.hidden) fl |= 2;
      if (q.swing > 0) fl |= 4;
      if (q.flash > 0) fl |= 8;
      fl |= q.armor << 4;
      if (q.inv > 0) fl |= 64;
      if (q.repelT > 0) fl |= 128;
      pl.push([q.id, r1(q.x), r1(q.y), Math.round(q.fx * 100) / 100, Math.round(q.fy * 100) / 100, Math.max(1, Math.round(q.hp)), WEAPONS.indexOf(q.weps[q.cur]), fl]);
    }
    const sp = [];
    for (const s of this.spiders) if (near(s.x, s.y)) sp.push([s.id, r1(s.x), r1(s.y), Math.round(s.hp), s.em > 0 ? Math.round(s.em * 10) / 10 : 0, s.flash > 0 ? 1 : 0]);
    const cr = [];
    for (const c of this.crates) if (near(c.x, c.y)) cr.push([c.id, Math.round(c.x), Math.round(c.y), c.rare ? 2 : c.bag ? 1 : 0, Math.round(c.prog * 100) / 100]);
    const hz = [];
    for (const h of this.hazards) if (near(h.x, h.y) || h.r > 0 && near(h.x, h.y)) {
      if (h.k === 0) hz.push([h.id, 0, r1(h.x), r1(h.y), Math.round(h.r), Math.round(h.warn * 10) / 10, Math.round(h.life * 10) / 10]);
      else hz.push([h.id, h.k, Math.round(h.x), Math.round(h.y), 0, Math.round(h.warn * 10) / 10, Math.round(h.life * 100) / 100]);
    }
    const pr = this.projs.filter(a => near(a.x, a.y)).map(a => [Math.round(a.x), Math.round(a.y), Math.round(a.vx), Math.round(a.vy)]);
    const mk = [];
    for (const h of this.hazards) if (h.k === 2) mk.push([Math.round(h.x), Math.round(h.y)]);
    for (const c of this.crates) if (c.rare) mk.push([Math.round(c.x), Math.round(c.y)]);
    const ro = [];
    for (const q of this.players.values()) ro.push([q.id, q.alive ? 1 : 0, q.kills]);
    const snap = {
      t: 's', k: this.tick, ph: PH[this.phase],
      tl: this.phase === 'loot' ? Math.max(0, this.lootLeft) : this.phase === 'tp' ? Math.max(0, this.tpLeft) : this.t,
      sr: Math.round(this.zoneR), al: this.alive().length, ro, mk,
      st: this.storm > 0 ? 1 : 0, pl, sp, cr, hz, pr,
      cam: p.alive ? null : [Math.round(p.camx), Math.round(p.camy)], spec: p.alive ? null : p.spec,
      me: {
        hp: Math.round(p.hp), al: p.alive ? 1 : 0, cur: WEAPONS.indexOf(p.weps[p.cur]), ws: p.weps.map(w => WEAPONS.indexOf(w)),
        ar: p.armor, mk: Math.round(p.mask * 10) / 10, aw: p.arrows, pt: p.pot, rp: p.rep, rt: Math.round(p.repelT * 10) / 10,
        cd: p.atkCd > 0 ? Math.round((p.atkCd / WSTAT[p.weps[p.cur]].cd) * 100) / 100 : 0,
        sl: p.slow > 0 ? 1 : 0, kl: p.kills, hid: p.hidden ? 1 : 0, inv: p.inv > 0 ? 1 : 0,
      },
      ev: p.evq,
    };
    p.evq = [];
    return snap;
  }
}
