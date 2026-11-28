// Contrôles : joystick tactile flottant (moitié gauche), boutons (droite), clavier (bureau).
export class Input {
  constructor() {
    this.s = { mx: 0, my: 0, a: 0, u: 0, pc: 0, rc: 0, wc: 0, sc: 0 };
    this.keys = new Set(); this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.btnA = false; this.btnU = false; this.enabled = false;
    const $ = (id) => document.getElementById(id);
    this.zone = $('touch'); this.base = $('joy'); this.knob = $('joyk');
    const R = 46;

    const place = (x, y) => { this.base.style.left = x + 'px'; this.base.style.top = y + 'px'; this.base.style.opacity = '1'; };
    this.zone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.joy.id !== null) return;
      if (e.clientX > window.innerWidth * 0.58) return;
      this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY; this.joy.x = this.joy.y = 0;
      try { this.zone.setPointerCapture(e.pointerId); } catch (err) {}
      place(e.clientX, e.clientY); this.knob.style.transform = 'translate(-50%,-50%)'; e.preventDefault();
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joy.id) return;
      let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy; const l = Math.hypot(dx, dy);
      if (l > R) { dx = dx / l * R; dy = dy / l * R; }
      this.joy.x = dx / R; this.joy.y = dy / R;
      this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; e.preventDefault();
    });
    const end = (e) => {
      if (e.pointerId !== this.joy.id) return;
      this.joy.id = null; this.joy.x = this.joy.y = 0; this.base.style.opacity = '0';
    };
    this.zone.addEventListener('pointerup', end); this.zone.addEventListener('pointercancel', end);

    const hold = (el, on, off) => {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch (err) {} el.classList.add('down'); on(); });
      const up = (e) => { el.classList.remove('down'); off && off(); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    };
    hold($('btn-atk'), () => { this.btnA = true; }, () => { this.btnA = false; });
    hold($('btn-use'), () => { this.btnU = true; }, () => { this.btnU = false; });
    hold($('btn-pot'), () => { this.s.pc++; });
    hold($('btn-rep'), () => { this.s.rc++; });
    hold($('btn-wep'), () => { this.s.wc++; });
    hold($('spec-next'), () => { this.s.sc++; });

    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (!e.repeat) {
        if (k === 'e') this.s.pc++; else if (k === 'r') this.s.rc++; else if (k === 'x' || k === 'tab') { this.s.wc++; e.preventDefault(); } else if (k === 'c') this.s.sc++;
      }
      this.keys.add(k); if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.btnA = false; this.btnU = false; });

    // Empêche le zoom / le défilement iOS
    const stop = (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); };
    document.addEventListener('touchmove', (e) => { if (e.target.closest && e.target.closest('.scroll')) return; stop(e); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('gesturechange', (e) => e.preventDefault());
    let lastTouch = 0;
    document.addEventListener('touchend', (e) => { const n = Date.now(); if (n - lastTouch < 350 && e.target.tagName !== 'INPUT') e.preventDefault(); lastTouch = n; }, { passive: false });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Mise à jour à chaque frame : combine joystick + clavier. */
  poll() {
    const K = this.keys; let mx = this.joy.x, my = this.joy.y;
    const has = (...ks) => ks.some(k => K.has(k));
    let kx = (has('d', 'arrowright') ? 1 : 0) - (has('a', 'q', 'arrowleft') ? 1 : 0);
    let ky = (has('s', 'arrowdown') ? 1 : 0) - (has('w', 'z', 'arrowup') ? 1 : 0);
    if (kx || ky) { const l = Math.hypot(kx, ky); mx = kx / l; my = ky / l; }
    const l = Math.hypot(mx, my);
    if (l < 0.18) { mx = 0; my = 0; } else if (l < 1) { const k = (l - 0.18) / 0.82; mx = mx / l * Math.min(1, k * 1.15); my = my / l * Math.min(1, k * 1.15); }
    this.s.mx = this.enabled ? mx : 0; this.s.my = this.enabled ? my : 0;
    this.s.a = this.enabled && (this.btnA || has(' ', 'j')) ? 1 : 0;
    this.s.u = this.enabled && (this.btnU || has('f')) ? 1 : 0;
    return this.s;
  }
}
