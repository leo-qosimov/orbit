// A living dotted orb. It breathes, listens to your mic, swirls while thinking,
// bursts when you finish something, and carries your tasks around it.

const TAU = Math.PI * 2;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isLight = () => {
  const t = document.documentElement.dataset.theme;
  if (t) return t === 'light';
  return matchMedia('(prefers-color-scheme: light)').matches;
};

export class Orb {
  constructor(canvas, opts = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.n = opts.points ?? 1400;
    this.small = !!opts.small;
    this.labelLayer = opts.labels || null;
    this.onLabel = opts.onLabel || (() => {});
    this.mode = 'idle';
    this.level = () => 0;
    this.hue = 258;
    this.t = Math.random() * 100;
    this.energy = 0;           // short kick, decays
    this.burstV = 0;           // radial burst
    this.burstHue = null;
    this.swirl = 0;            // eased thinking amount
    this.listen = 0;           // eased listening amount
    this.amp = 0;              // eased mic level
    this.tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    this.labels = [];
    this.pts = [];
    for (let i = 0; i < this.n; i++) {
      const y = 1 - (i / (this.n - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = i * Math.PI * (3 - Math.sqrt(5));
      this.pts.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, s: Math.random(), lat: Math.asin(y) });
    }
    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
    new ResizeObserver(this.resize).observe(canvas);
    this.resize();
    this.visible = true;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.kickLoop(); }).observe(canvas);
    }
    document.addEventListener('visibilitychange', () => this.kickLoop());
    if (!this.small) {
      addEventListener('pointermove', (e) => {
        const r = canvas.getBoundingClientRect();
        this.tilt.tx = ((e.clientY - (r.top + r.height / 2)) / innerHeight) * 0.6;
        this.tilt.ty = ((e.clientX - (r.left + r.width / 2)) / innerWidth) * 0.8;
      }, { passive: true });
    }
    this.running = false;
    this.kickLoop();
  }
  kickLoop() {
    const go = this.visible && !document.hidden;
    if (go && !this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame(this.frame); }
    if (!go) this.running = false;
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    const d = Math.min(devicePixelRatio || 1, 2);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.c.width = this.w * d; this.c.height = this.h * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    if (reduced()) this.draw(0);
  }
  setMode(m) { if (m !== this.mode) { this.mode = m; this.energy = Math.min(1.5, this.energy + 0.6); } }
  setLevel(fn) { this.level = fn || (() => 0); }
  setHue(h) { this.hue = h; }
  kick(v = 0.8) { this.energy = Math.min(2, this.energy + v); }
  burst(hue) { this.burstV = 1; this.burstHue = hue ?? null; this.kick(1.2); }

  setLabels(items) {
    if (!this.labelLayer) return;
    const keep = new Map(this.labels.map((l) => [l.id, l]));
    const next = [];
    for (const it of items.slice(0, 9)) {
      let l = keep.get(it.id);
      if (!l) {
        const el = document.createElement('button');
        el.className = 'olabel';
        el.innerHTML = '<i></i><span></span>';
        el.addEventListener('click', () => this.onLabel(it.id));
        this.labelLayer.appendChild(el);
        l = { id: it.id, el, born: performance.now() };
      }
      l.el.dataset.u = it.urgency || '';
      l.el.querySelector('span').textContent = it.title;
      l.el.setAttribute('aria-label', 'Open ' + it.title);
      keep.delete(it.id);
      next.push(l);
    }
    for (const l of keep.values()) {
      l.el.style.transition = 'opacity .4s, transform .4s';
      l.el.style.opacity = '0';
      setTimeout(() => l.el.remove(), 420);
    }
    this.labels = next;
    if (reduced()) this.draw(0);
  }

  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.draw(dt);
    requestAnimationFrame(this.frame);
  }

  draw(dt) {
    const { ctx, w, h } = this;
    const still = reduced();
    if (!still) this.t += dt;
    const t = this.t;
    const k = 1 - Math.exp(-dt * 6);
    const raw = Math.min(1, this.level() || 0);
    this.amp += (raw - this.amp) * (raw > this.amp ? 0.5 : 0.12);
    this.listen += ((this.mode === 'listening' ? 1 : 0) - this.listen) * k;
    this.swirl += ((this.mode === 'thinking' ? 1 : 0) - this.swirl) * k;
    this.energy *= Math.exp(-dt * 2.2);
    this.burstV *= Math.exp(-dt * 2.8);
    this.tilt.x += (this.tilt.tx - this.tilt.x) * k * 0.5;
    this.tilt.y += (this.tilt.ty - this.tilt.y) * k * 0.5;

    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const base = Math.min(w, h) * (this.small ? 0.36 : this.labelLayer ? 0.27 : 0.34);
    const breath = still ? 1 : 1 + Math.sin(t * 1.3) * 0.025 + this.energy * 0.06 + (this.mode === 'speaking' ? Math.sin(t * 9) * 0.04 : 0);
    const R = base * breath;
    const light = isLight();
    const hue = this.burstHue != null && this.burstV > 0.05 ? this.burstHue : this.hue;

    // Soft halo
    const glow = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 2.1);
    const ga = (light ? 0.18 : 0.30) + this.amp * 0.25 + this.energy * 0.12;
    glow.addColorStop(0, `hsla(${hue},95%,${light ? 60 : 62}%,${ga})`);
    glow.addColorStop(0.45, `hsla(${hue + 40},95%,60%,${ga * 0.35})`);
    glow.addColorStop(1, 'hsla(0,0%,0%,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const rotY = t * (0.22 + this.swirl * 0.9) + this.tilt.y;
    const rotX = -0.35 + this.tilt.x + Math.sin(t * 0.3) * 0.06;
    const cyR = Math.cos(rotY), syR = Math.sin(rotY), cxR = Math.cos(rotX), sxR = Math.sin(rotX);
    const wob = 0.05 + this.energy * 0.08 + this.amp * 0.34;

    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i];
      let x = p.x, y = p.y, z = p.z;
      // Thinking: dots gather into flowing bands
      if (this.swirl > 0.01) {
        const band = Math.round(p.lat / 0.26) * 0.26;
        const ny = Math.sin(band + Math.sin(t * 2 + p.s * 6) * 0.05);
        const f = this.swirl * 0.85;
        const rr = Math.sqrt(Math.max(0, 1 - ny * ny));
        const ang = Math.atan2(z, x) + t * (0.6 + (band * 1.7) % 1) * this.swirl;
        x = x * (1 - f) + Math.cos(ang) * rr * f;
        z = z * (1 - f) + Math.sin(ang) * rr * f;
        y = y * (1 - f) + ny * f;
      }
      // Organic surface noise plus voice ripples running down the latitudes
      let n = Math.sin(x * 3.1 + t * 1.1) * Math.sin(y * 3.7 + t * 0.9) * Math.sin(z * 2.9 + t * 1.3);
      if (this.listen > 0.01) n += Math.sin(p.lat * 9 - t * 7) * this.listen * (0.25 + this.amp * 1.4);
      let rad = 1 + n * wob + this.burstV * (0.6 + p.s * 1.1);
      x *= rad; y *= rad; z *= rad;
      // rotate
      const x1 = x * cyR + z * syR;
      const z1 = -x * syR + z * cyR;
      const y1 = y * cxR - z1 * sxR;
      const z2 = y * sxR + z1 * cxR;
      const depth = (z2 + 1.6) / 3.2;             // 0 back, 1 front
      const persp = 1 / (1.9 - z2 * 0.35);
      const sx = cx + x1 * R * persp * 1.6;
      const sy = cy + y1 * R * persp * 1.6;
      const size = (0.55 + depth * 1.7 + this.amp * 0.6) * (this.small ? 0.7 : 1);
      const hh = hue + (y1 * 30) + depth * 25;
      const a = (light ? 0.25 : 0.12) + depth * (light ? 0.7 : 0.85);
      ctx.fillStyle = `hsla(${hh},${light ? 85 : 95}%,${light ? 45 + depth * 10 : 58 + depth * 22}%,${a})`;
      ctx.beginPath();
      ctx.arc(sx, sy, size, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Orbiting task labels
    if (this.labelLayer && this.labels.length) {
      const n = this.labels.length;
      const ring = R * 1.75;
      for (let i = 0; i < n; i++) {
        const l = this.labels[i];
        const a = (still ? 0 : t * 0.11) + (i / n) * TAU + 0.6;
        const tiltR = 0.42 + this.tilt.x * 0.4;
        const x = Math.cos(a) * ring * 1.08;
        const z = Math.sin(a);
        const y = Math.sin(a) * ring * Math.sin(tiltR) * 0.85 - R * 0.05;
        const front = (z + 1) / 2;
        const s = 0.78 + front * 0.32;
        const grow = Math.min(1, (performance.now() - l.born) / 700);
        const e = 1 - Math.pow(1 - grow, 3);
        l.el.style.transform = `translate(-50%,-50%) translate(${x * e}px, ${y * e}px) scale(${s * (0.6 + 0.4 * e)})`;
        l.el.style.opacity = String((0.35 + front * 0.65) * e);
        l.el.style.zIndex = front > 0.5 ? '3' : '1';
        l.el.style.filter = front < 0.35 ? 'blur(.6px)' : 'none';
      }
    }
  }
}
