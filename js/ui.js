// Interface DOM : écrans, HUD, bannières.
import { ICONS } from './render.js';
import { CFG } from './config.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const WK = ['fist', 'sword', 'spear', 'bow'];
const WNAME = ['Poings', 'Épée', 'Lance', 'Arc'];
const iconURL = {};
export function icon(name) { return iconURL[name] || (iconURL[name] = ICONS[name].toDataURL()); }

export class UI {
  constructor() {
    this.screens = ['title', 'lobby', 'end'];
    this.last = {}; this.bannerT = 0; this.hintT = 0; this.lastCount = -1; this.lastTick = -1;
    this.invEl = $('inv');
    $('btn-mute').textContent = audio.isMuted() ? '🔇' : '🔊';
    $('btn-mute').addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); audio.unlock(); audio.setMuted(!audio.isMuted()); $('btn-mute').textContent = audio.isMuted() ? '🔇' : '🔊';
    });
    $('pot-img').src = icon('pot'); $('rep-img').src = icon('rep');
  }

  show(name) {
    for (const s of this.screens) $('screen-' + s).classList.toggle('hidden', s !== name);
    $('hud').classList.toggle('hidden', name !== null);
  }
  showGame() { for (const s of this.screens) $('screen-' + s).classList.add('hidden'); $('hud').classList.remove('hidden'); this.last = {}; $('feed').innerHTML = ''; }

  msg(el, text, cls = '') { const e = $(el); e.textContent = text; e.className = 'msg ' + cls; }
  toast(text, ms = 3200) {
    const t = $('toast'); t.textContent = text; t.classList.add('show'); clearTimeout(this._tt);
    this._tt = setTimeout(() => t.classList.remove('show'), ms);
  }

  renderLobby(players, code, isHost, myId, min) {
    $('lobby-code').textContent = code;
    const ul = $('players'); ul.innerHTML = '';
    for (const p of players) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="dot" style="background:${p.col}"></span><span></span><span class="tagme"></span>`;
      li.children[1].textContent = p.name; li.children[2].textContent = (p.id === 0 ? '👑 hôte' : '') + (p.id === myId ? (p.id === 0 ? ' · ' : '') + 'toi' : '');
      ul.appendChild(li);
    }
    const start = $('btn-start');
    start.classList.toggle('hidden', !isHost);
    const ok = players.length >= min;
    start.disabled = !ok;
    this.msg('lobby-info', isHost ? (ok ? `${players.length} joueur(s) prêt(s). Lance quand tu veux !` : `Il faut au moins ${min} joueurs. Partage le code !`) : "En attente du lancement par l'hôte…", ok && isHost ? 'ok' : '');
  }

  renderEnd(result, myId, isHost, names) {
    const win = result.winner;
    $('end-title').textContent = win === null ? 'Match nul' : win === myId ? '🏆 VICTOIRE !' : '🏆 ' + (result.rank.find(r => r.id === win) || {}).name + ' gagne';
    const ol = $('rank'); ol.innerHTML = '';
    result.rank.forEach((r, i) => {
      const li = document.createElement('li'); if (i === 0 && win !== null) li.className = 'win';
      li.innerHTML = `<span class="pl">#${r.place}</span><span class="dot" style="background:${r.col}"></span><span></span><span class="k"></span>`;
      li.children[2].textContent = r.name + (r.id === myId ? ' (toi)' : ''); li.children[3].textContent = r.kills + ' ⚔';
      ol.appendChild(li);
    });
    $('btn-again').classList.toggle('hidden', !isHost);
    this.msg('end-wait', isHost ? '' : "En attente de l'hôte…");
  }

  banner(kind, text) {
    const b = $('banner'); b.textContent = text; b.className = 'show ' + kind; clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => { b.classList.remove('show'); }, kind === 'win' ? 6000 : 4200);
  }
  hint(text, ms = 4500) { const h = $('hint'); h.textContent = text; h.classList.add('show'); clearTimeout(this.hintT); this.hintT = setTimeout(() => h.classList.remove('show'), ms); }
  feed(text) {
    const d = document.createElement('div'); d.textContent = text; $('feed').appendChild(d);
    setTimeout(() => d.remove(), 6000); while ($('feed').children.length > 4) $('feed').firstChild.remove();
  }
  bigCount(n) {
    const e = $('bigcount'); e.textContent = n; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
  }

  /** Met à jour le HUD (n'écrit dans le DOM que ce qui change). */
  update(cl) {
    const me = cl.me, L = this.last; const set = (k, v, fn) => { if (L[k] !== v) { L[k] = v; fn(v); } };
    set('hp', me.hp, v => { $('hp-fill').style.width = Math.max(0, v) + '%'; $('hp-txt').textContent = Math.max(0, v); $('hp-fill').className = v < 25 ? 'low' : v < 50 ? 'mid' : ''; });
    const wk = WK[me.cur] || 'fist';
    set('inv', [me.ar, me.mk > 0 ? Math.ceil(me.mk) : 0, me.aw, me.cur, me.rt > 0 ? Math.ceil(me.rt) : 0].join(), () => {
      const chips = [];
      chips.push(`<div class="chip"><img src="${icon(wk)}">${WNAME[me.cur] || ''}</div>`);
      if (me.ar) chips.push(`<div class="chip"><img src="${icon('ar' + me.ar)}">${me.ar === 2 ? 'Fer' : 'Cuir'}</div>`);
      if (me.mk > 0) chips.push(`<div class="chip warn"><img src="${icon('mask')}">${Math.ceil(me.mk)}s</div>`);
      if (wk === 'bow' || me.aw) chips.push(`<div class="chip"><img src="${icon('arw')}">${me.aw}</div>`);
      if (me.rt > 0) chips.push(`<div class="chip gold"><img src="${icon('rep')}">${Math.ceil(me.rt)}s</div>`);
      this.invEl.innerHTML = chips.join('');
    });
    set('wep', wk, v => { $('wep-img').src = icon(v); $('atk-img').src = icon(v); });
    set('pt', me.pt, v => { $('pot-n').textContent = v; $('btn-pot').classList.toggle('off', v === 0); });
    set('rp', me.rp, v => { $('rep-n').textContent = v; $('btn-rep').classList.toggle('off', v === 0); });
    set('wsl', me.ws.length, v => $('btn-wep').classList.toggle('hidden', v < 2));
    const cd = Math.round((me.cd || 0) * 20); set('cd', cd, v => { $('cd-ring').firstElementChild.style.strokeDashoffset = 100.5 * (1 - v / 20); });
    set('al', cl.aliveCount, v => { $('alive').textContent = '👥 ' + v + '/' + cl.names.size; });

    // bouton « Ouvrir » (visible à côté d'une caisse) + progression
    const nc = !!cl.nearCrate() && me.al;
    set('nc', nc, v => $('btn-use').classList.toggle('hidden', !v));
    const pr = cl.nearCrate() ? Math.round((cl.nearCrate()[4] || 0) * 40) : 0;
    set('prog', pr, v => { $('use-ring').firstElementChild.style.strokeDashoffset = 100.5 * (1 - v / 40); });

    // phase + minuteur
    const ph = cl.phase; let lbl = '', timer = '', urgent = false;
    if (ph === 0) { lbl = 'TÉLÉPORTATION DANS'; const s = Math.ceil(cl.tl); timer = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); urgent = s <= 10; }
    else if (ph === 1) { lbl = 'TÉLÉPORTATION'; timer = Math.ceil(cl.tl); urgent = true; }
    else if (ph === 2) { lbl = cl.tl > 40 ? '🌊 LA MARÉE MONTE' : 'SURVIE'; const s = Math.floor(cl.tl); timer = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
    else { lbl = 'FIN'; timer = ''; }
    set('lbl', lbl, v => { $('phase-lbl').textContent = v; });
    set('tim', timer + (urgent ? 'u' : ''), () => { const t = $('phase-timer'); t.textContent = timer; t.classList.toggle('urgent', urgent); });
    // compte à rebours géant + bips
    const cnt = (ph === 0 && cl.tl <= 5.2) || ph === 1 ? Math.ceil(cl.tl - (ph === 0 ? 0.0 : 0)) : -1;
    if (cnt !== this.lastCount) { this.lastCount = cnt; if (cnt > 0 && cnt <= 5) { this.bigCount(cnt); audio.sfx('tick'); } }

    // spectateur
    const dead = !me.al && cl.phase !== 3;
    set('dead', dead, v => $('spec').classList.toggle('hidden', !v));
    if (dead) { const nm = cl.names.get(cl.spec) || '…'; set('specn', nm, v => { $('spec-name').textContent = v; }); }
    set('net', cl.ping, v => { $('net').textContent = v ? v + ' ms' : ''; });
  }
}
