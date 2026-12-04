/* LED Zones — animated "video templates".
 * Every template is generated live on a <canvas>, so it fits any LED resolution,
 * follows your colours, and every setting (speed, density, size, angle, colours…) is editable.
 */
(function (global) {
  'use strict';
  const TAU = Math.PI * 2;

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hexRgb(hex) { let h = String(hex || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgba(hex, a) { const c = hexRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.max(0, Math.min(1, a)) + ')'; }

  // ---------------- parameter definitions (shown as sliders in the control panel) ----------------
  const PARAMS = {
    speed:     { label: 'Speed',      min: 0,   max: 3,   step: 0.05, def: 1 },
    density:   { label: 'Amount',     min: 0.2, max: 3,   step: 0.05, def: 1 },
    size:      { label: 'Size',       min: 0.2, max: 3,   step: 0.05, def: 1 },
    angle:     { label: 'Angle',      min: -90, max: 90,  step: 1,    def: 0 },
    intensity: { label: 'Brightness', min: 0,   max: 2,   step: 0.05, def: 1 },
    seed:      { label: 'Variation',  min: 1,   max: 99,  step: 1,    def: 7 }
  };
  const COLOR_PARAMS = { a: 'Colour 1', b: 'Colour 2', base: 'Base', base2: 'Base 2' };

  // ---------------- renderers ----------------
  function base(ctx, W, H, C, vertical) {
    const g = vertical === false ? ctx.createLinearGradient(0, 0, W, 0) : ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, C.base); g.addColorStop(0.5, C.base2); g.addColorStop(1, C.base);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const comp = (C) => (C.light ? 'source-over' : 'lighter');
  const U = (W, H) => Math.min(W, H) / 1080; // unit scale so templates look the same at any size

  const R = {
    solid(ctx, W, H, t, P, C) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = C.base; ctx.fillRect(0, 0, W, H); },

    gradient(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      ctx.globalCompositeOperation = comp(C);
      const blobs = 4;
      for (let i = 0; i < blobs; i++) {
        const ph = t * 0.05 * P.speed + i * 1.7 + P.seed;
        const x = W * (0.5 + 0.42 * Math.sin(ph * 1.3 + i)), y = H * (0.5 + 0.42 * Math.cos(ph * 0.9 + i * 2));
        const r = Math.max(W, H) * 0.55 * P.size;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rgba(i % 2 ? C.b : C.a, 0.28 * P.intensity)); g.addColorStop(1, rgba(i % 2 ? C.b : C.a, 0));
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
    },

    beams(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const D = Math.hypot(W, H), u = U(W, H);
      if (!S.b) { const r = mulberry32(P.seed * 977); S.b = Array.from({ length: Math.round(16 * P.density) }, () => ({ p: r(), y: r(), w: 1 + r() * 5, v: 0.3 + r() * 0.8, len: 0.25 + r() * 0.5, c: r() < 0.6 })); }
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate((P.angle || -22) * Math.PI / 180);
      ctx.globalCompositeOperation = comp(C);
      for (const b of S.b) {
        const y = (b.y - 0.5) * D;
        ctx.strokeStyle = rgba(b.c ? C.a : C.b, 0.08 * P.intensity); ctx.lineWidth = 1 * u; ctx.beginPath(); ctx.moveTo(-D / 2, y); ctx.lineTo(D / 2, y); ctx.stroke();
        const head = (((b.p + t * 0.06 * b.v * P.speed) % 1.6) - 0.3) * D - D / 2, L = b.len * D;
        const g = ctx.createLinearGradient(head - L, 0, head, 0);
        g.addColorStop(0, rgba(b.c ? C.a : C.b, 0)); g.addColorStop(0.85, rgba(b.c ? C.a : C.b, 0.75 * P.intensity)); g.addColorStop(1, rgba('#ffffff', 0.9 * P.intensity));
        ctx.strokeStyle = g; ctx.lineCap = 'round';
        ctx.lineWidth = b.w * 5 * P.size * u; ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.moveTo(head - L, y); ctx.lineTo(head, y); ctx.stroke();
        ctx.lineWidth = b.w * P.size * u; ctx.globalAlpha = 1; ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = 1;
    },

    hexgrid(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const u = U(W, H), s = 46 * P.size * u, hw = Math.sqrt(3) * s, cx = W / 2, cy = H / 2, md = Math.hypot(cx, cy);
      ctx.globalCompositeOperation = comp(C); ctx.lineWidth = Math.max(1, 2 * u);
      for (let row = -1, y = 0; y < H + s * 2; row++, y = row * s * 1.5) {
        for (let x = (row % 2 ? hw / 2 : 0) - hw; x < W + hw; x += hw) {
          const d = Math.hypot(x - cx, y - cy) / md;
          const wave = Math.pow(Math.max(0, Math.sin(d * 9 * P.density - t * 1.6 * P.speed)), 6);
          ctx.strokeStyle = rgba(wave > 0.5 ? C.b : C.a, (0.07 + 0.6 * wave) * P.intensity);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) { const a = TAU * k / 6 + Math.PI / 6; ctx.lineTo(x + Math.cos(a) * s * 0.92, y + Math.sin(a) * s * 0.92); }
          ctx.closePath(); ctx.stroke();
        }
      }
    },

    plexus(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H), n = Math.round(70 * P.density);
      if (!S.p) { const r = mulberry32(P.seed * 31); S.p = Array.from({ length: n }, () => ({ x: r() * W, y: r() * H, vx: (r() - 0.5) * 40, vy: (r() - 0.5) * 40 })); S.last = t; }
      const dt = Math.min(0.1, t - S.last); S.last = t;
      const md = 170 * P.size * u;
      ctx.globalCompositeOperation = comp(C);
      for (const p of S.p) { p.x = (p.x + p.vx * dt * P.speed * u + W) % W; p.y = (p.y + p.vy * dt * P.speed * u + H) % H; }
      ctx.lineWidth = 1.2 * u;
      for (let i = 0; i < S.p.length; i++) for (let j = i + 1; j < S.p.length; j++) {
        const a = S.p[i], b = S.p[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < md) { ctx.strokeStyle = rgba(C.a, (1 - d / md) * 0.5 * P.intensity); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
      for (const p of S.p) { ctx.fillStyle = rgba(C.b, 0.9 * P.intensity); ctx.beginPath(); ctx.arc(p.x, p.y, 3 * P.size * u, 0, TAU); ctx.fill(); }
    },

    aurora(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      ctx.globalCompositeOperation = comp(C);
      const bands = Math.max(2, Math.round(4 * P.density));
      for (let i = 0; i < bands; i++) {
        const col = i % 2 ? C.b : C.a, y0 = H * (0.25 + 0.5 * i / bands), amp = H * 0.12 * P.size;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += W / 60) {
          const y = y0 + Math.sin(x / W * TAU * 1.2 + t * 0.35 * P.speed + i * 1.9 + P.seed) * amp + Math.sin(x / W * TAU * 2.7 - t * 0.21 * P.speed + i) * amp * 0.4;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(W, H); ctx.closePath();
        const g = ctx.createLinearGradient(0, y0 - amp, 0, y0 + H * 0.45);
        g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.15, rgba(col, 0.35 * P.intensity)); g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g; ctx.fill();
      }
    },

    tunnel(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      ctx.globalCompositeOperation = comp(C);
      const n = Math.round(16 * P.density), u = U(W, H);
      for (let i = 0; i < n; i++) {
        const z = ((i / n) + t * 0.08 * P.speed) % 1, s = Math.pow(z, 2.2) * 1.3 * P.size;
        const w = W * s, h = H * s, r = Math.min(w, h) * 0.08;
        ctx.strokeStyle = rgba(i % 2 ? C.b : C.a, z * 0.9 * P.intensity); ctx.lineWidth = Math.max(1, 8 * z * u);
        ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate((P.angle || 0) * Math.PI / 180 * z);
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h); ctx.stroke(); ctx.restore();
      }
    },

    bokeh(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H);
      if (!S.k) { const r = mulberry32(P.seed * 101); S.k = Array.from({ length: Math.round(30 * P.density) }, () => ({ x: r(), y: r(), r: 30 + r() * 120, v: 0.2 + r(), c: r() < 0.5, ph: r() * TAU })); }
      ctx.globalCompositeOperation = comp(C);
      for (const k of S.k) {
        const x = ((k.x + t * 0.01 * k.v * P.speed) % 1.2 - 0.1) * W, y = (k.y + Math.sin(t * 0.3 * P.speed + k.ph) * 0.03) * H, rr = k.r * P.size * u;
        const a = (0.18 + 0.12 * Math.sin(t * 0.8 * P.speed + k.ph)) * P.intensity;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, rgba(k.c ? C.a : C.b, a)); g.addColorStop(0.7, rgba(k.c ? C.a : C.b, a * 0.6)); g.addColorStop(1, rgba(k.c ? C.a : C.b, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
      }
    },

    circuit(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H), g = 40 * P.size * u;
      if (!S.c) {
        const r = mulberry32(P.seed * 7);
        S.c = Array.from({ length: Math.round(36 * P.density) }, () => {
          let x = Math.round(r() * W / g) * g, y = Math.round(r() * H / g) * g; const pts = [[x, y]]; let len = 0;
          for (let k = 0; k < 3 + r() * 4; k++) { const horiz = k % 2 === 0; const d = (r() < 0.5 ? -1 : 1) * g * (2 + Math.floor(r() * 6)); if (horiz) x += d; else y += d; len += Math.abs(d); pts.push([x, y]); }
          return { pts, len, off: r(), v: 0.5 + r(), c: r() < 0.6 };
        });
      }
      ctx.globalCompositeOperation = comp(C); ctx.lineWidth = 2 * u; ctx.lineJoin = 'round';
      for (const c of S.c) {
        ctx.strokeStyle = rgba(c.c ? C.a : C.b, 0.18 * P.intensity); ctx.beginPath(); c.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
        ctx.fillStyle = rgba(c.c ? C.a : C.b, 0.5 * P.intensity); const e = c.pts[c.pts.length - 1]; ctx.beginPath(); ctx.arc(e[0], e[1], 4 * u, 0, TAU); ctx.fill();
        let pos = ((c.off + t * 0.15 * c.v * P.speed) % 1) * c.len;
        for (let i = 1; i < c.pts.length; i++) {
          const a = c.pts[i - 1], b = c.pts[i], sl = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
          if (pos <= sl) { const f = pos / sl, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
            const gr = ctx.createRadialGradient(x, y, 0, x, y, 18 * u); gr.addColorStop(0, rgba('#ffffff', 0.9 * P.intensity)); gr.addColorStop(0.3, rgba(c.c ? C.a : C.b, 0.8 * P.intensity)); gr.addColorStop(1, rgba(C.a, 0));
            ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, 18 * u, 0, TAU); ctx.fill(); break; }
          pos -= sl;
        }
      }
    },

    starfield(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H);
      if (!S.s) { const r = mulberry32(P.seed * 13); S.s = Array.from({ length: Math.round(350 * P.density) }, () => ({ x: r() * 2 - 1, y: r() * 2 - 1, z: r(), c: r() < 0.5 })); S.last = t; }
      const dt = Math.min(0.1, t - S.last); S.last = t;
      ctx.globalCompositeOperation = comp(C);
      for (const s of S.s) {
        s.z -= dt * 0.15 * P.speed; if (s.z <= 0.02) s.z += 1;
        const k = 0.5 / s.z, x = W / 2 + s.x * W * k * 0.5, y = H / 2 + s.y * H * k * 0.5;
        if (x < 0 || x > W || y < 0 || y > H) { s.z = 1; continue; }
        const r = Math.max(0.6, (1 - s.z) * 3.5 * P.size * u);
        ctx.fillStyle = rgba(s.c ? C.a : C.b, (1 - s.z) * P.intensity); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
    },

    waves(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const u = U(W, H), n = Math.round(22 * P.density);
      ctx.globalCompositeOperation = comp(C); ctx.lineWidth = 2 * P.size * u;
      for (let i = 0; i < n; i++) {
        const f = i / n, y0 = H * (0.2 + 0.6 * f), amp = H * 0.08 * P.size;
        const g = ctx.createLinearGradient(0, 0, W, 0);
        g.addColorStop(0, rgba(C.a, 0)); g.addColorStop(0.5, rgba(f < 0.5 ? C.a : C.b, 0.55 * P.intensity)); g.addColorStop(1, rgba(C.b, 0));
        ctx.strokeStyle = g; ctx.beginPath();
        for (let x = 0; x <= W; x += W / 80) ctx.lineTo(x, y0 + Math.sin(x / W * TAU * 1.5 + t * 0.6 * P.speed + f * 3) * amp * Math.sin(f * Math.PI));
        ctx.stroke();
      }
    },

    rings(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const u = U(W, H), n = Math.round(10 * P.density), M = Math.hypot(W, H) / 2;
      ctx.globalCompositeOperation = comp(C);
      for (let i = 0; i < n; i++) {
        const z = ((i / n) + t * 0.07 * P.speed) % 1;
        ctx.strokeStyle = rgba(i % 2 ? C.b : C.a, (1 - z) * 0.7 * P.intensity); ctx.lineWidth = (2 + 10 * (1 - z)) * P.size * u;
        ctx.beginPath(); ctx.arc(W / 2, H / 2, z * M, 0, TAU); ctx.stroke();
      }
    },

    grid3d(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const u = U(W, H), hy = H * 0.5, vx = W / 2;
      ctx.globalCompositeOperation = comp(C);
      const hg = ctx.createLinearGradient(0, hy - H * 0.2, 0, hy + 4);
      hg.addColorStop(0, rgba(C.b, 0)); hg.addColorStop(1, rgba(C.b, 0.5 * P.intensity)); ctx.fillStyle = hg; ctx.fillRect(0, hy - H * 0.2, W, H * 0.2);
      ctx.lineWidth = 2 * u;
      const rows = Math.round(14 * P.density);
      for (let i = 0; i < rows; i++) {
        const z = ((i / rows) + t * 0.12 * P.speed) % 1, y = hy + Math.pow(z, 2.4) * (H - hy);
        ctx.strokeStyle = rgba(C.a, z * 0.9 * P.intensity); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      const cols = Math.round(24 * P.density / P.size);
      for (let i = -cols; i <= cols; i++) {
        ctx.strokeStyle = rgba(C.a, 0.55 * P.intensity); ctx.beginPath(); ctx.moveTo(vx, hy); ctx.lineTo(vx + i * (W / cols) * 1.6, H); ctx.stroke();
      }
    },

    rays(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const n = Math.max(1, Math.round(6 * P.density));
      ctx.globalCompositeOperation = comp(C);
      for (let i = 0; i < n; i++) {
        const x = W * (i + 0.5) / n, a = Math.sin(t * 0.4 * P.speed + i * 1.3 + P.seed) * 0.45 + (P.angle || 0) * Math.PI / 180;
        const len = H * 1.4, spread = 0.13 * P.size;
        ctx.save(); ctx.translate(x, -H * 0.02); ctx.rotate(a);
        const g = ctx.createLinearGradient(0, 0, 0, len);
        g.addColorStop(0, rgba('#ffffff', 0.6 * P.intensity)); g.addColorStop(0.1, rgba(i % 2 ? C.b : C.a, 0.45 * P.intensity)); g.addColorStop(1, rgba(i % 2 ? C.b : C.a, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.lineTo(Math.tan(spread) * len, len); ctx.lineTo(-Math.tan(spread) * len, len); ctx.closePath(); ctx.fill(); ctx.restore();
      }
    },

    rain(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H);
      if (!S.r) { const r = mulberry32(P.seed * 17); S.r = Array.from({ length: Math.round(90 * P.density) }, () => ({ x: r(), o: r(), v: 0.4 + r(), l: 0.1 + r() * 0.3, c: r() < 0.7 })); }
      ctx.globalCompositeOperation = comp(C); ctx.lineCap = 'round';
      for (const d of S.r) {
        const y = (((d.o + t * 0.18 * d.v * P.speed) % 1.4) - 0.2) * H, L = d.l * H * P.size, x = d.x * W;
        const g = ctx.createLinearGradient(0, y - L, 0, y);
        g.addColorStop(0, rgba(d.c ? C.a : C.b, 0)); g.addColorStop(1, rgba(d.c ? C.a : C.b, 0.85 * P.intensity));
        ctx.strokeStyle = g; ctx.lineWidth = 3 * u * P.size; ctx.beginPath(); ctx.moveTo(x, y - L); ctx.lineTo(x, y); ctx.stroke();
      }
    },

    stripes(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const D = Math.hypot(W, H), sw = 90 * P.size * U(W, H), off = (t * 40 * P.speed) % (sw * 2);
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(((P.angle || 35)) * Math.PI / 180);
      ctx.globalCompositeOperation = comp(C);
      let i = 0;
      for (let x = -D / 2 - sw * 2 + off; x < D / 2; x += sw, i++) { ctx.fillStyle = rgba(i % 2 ? C.a : C.b, (i % 2 ? 0.12 : 0.05) * P.intensity * P.density); ctx.fillRect(x, -D / 2, sw * 0.5, D); }
      ctx.restore();
    },

    lowpoly(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H), s = 120 * P.size * u, cols = Math.ceil(W / s) + 2, rows = Math.ceil(H / s) + 2;
      if (!S.v || S.cols !== cols || S.rows !== rows) { const r = mulberry32(P.seed * 3); S.cols = cols; S.rows = rows; S.v = []; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) S.v.push([(i - 1 + (r() - 0.5) * 0.7) * s, (j - 1 + (r() - 0.5) * 0.7) * s, r() * TAU]); }
      ctx.globalCompositeOperation = comp(C);
      const V = (i, j) => S.v[j * cols + i];
      for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) for (let k = 0; k < 2; k++) {
        const a = V(i, j), b = k ? V(i + 1, j + 1) : V(i + 1, j), c = k ? V(i, j + 1) : V(i + 1, j + 1);
        const ph = (a[2] + b[2] + c[2]) / 3, l = (0.5 + 0.5 * Math.sin(t * 0.7 * P.speed + ph * 3)) * 0.22 * P.intensity * P.density;
        ctx.fillStyle = rgba((i + j + k) % 3 ? C.a : C.b, l); ctx.strokeStyle = rgba(C.a, 0.08 * P.intensity);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    },

    confetti(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      const u = U(W, H);
      if (!S.f) { const r = mulberry32(P.seed * 19); S.f = Array.from({ length: Math.round(120 * P.density) }, () => ({ x: r(), o: r(), v: 0.4 + r(), sp: r() * 6, c: Math.floor(r() * 3), w: 0.5 + r() })); }
      const cols = [C.a, C.b, '#ffffff'];
      for (const f of S.f) {
        const y = (((f.o + t * 0.06 * f.v * P.speed) % 1.1) - 0.05) * H, x = (f.x + Math.sin(t * 0.8 * P.speed + f.sp) * 0.02) * W;
        ctx.save(); ctx.translate(x, y); ctx.rotate(t * f.sp * 0.5 * P.speed); ctx.scale(Math.cos(t * f.sp * P.speed), 1);
        ctx.fillStyle = rgba(cols[f.c], 0.9 * Math.min(1, P.intensity)); ctx.fillRect(-7 * P.size * u * f.w, -4 * P.size * u, 14 * P.size * u * f.w, 8 * P.size * u); ctx.restore();
      }
    },

    fog(ctx, W, H, t, P, C, S) {
      base(ctx, W, H, C);
      if (!S.g) { const r = mulberry32(P.seed * 23); S.g = Array.from({ length: Math.round(10 * P.density) }, () => ({ x: r(), y: 0.4 + r() * 0.6, r: 0.3 + r() * 0.4, v: 0.3 + r(), c: r() < 0.5 })); }
      ctx.globalCompositeOperation = comp(C);
      for (const g of S.g) {
        const x = ((g.x + t * 0.008 * g.v * P.speed) % 1.6 - 0.3) * W, y = g.y * H, rr = g.r * W * P.size;
        const gr = ctx.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, rgba(g.c ? C.a : C.b, 0.16 * P.intensity)); gr.addColorStop(1, rgba(g.c ? C.a : C.b, 0));
        ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      }
    },

    equalizer(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const n = Math.round(48 * P.density), bw = W / n, u = U(W, H);
      ctx.globalCompositeOperation = comp(C);
      for (let i = 0; i < n; i++) {
        const v = 0.15 + 0.85 * Math.abs(Math.sin(t * 2.1 * P.speed + i * 0.45 + P.seed) * Math.sin(t * 1.3 * P.speed + i * 0.17) * Math.cos(i * 0.05 + t * 0.3));
        const h = v * H * 0.6 * P.size, x = i * bw;
        const g = ctx.createLinearGradient(0, H, 0, H - h); g.addColorStop(0, rgba(C.a, 0.85 * P.intensity)); g.addColorStop(1, rgba(C.b, 0.85 * P.intensity));
        ctx.fillStyle = g;
        const seg = 14 * u; for (let y = 0; y < h; y += seg) ctx.fillRect(x + bw * 0.12, H - y - seg * 0.7, bw * 0.76, seg * 0.7);
        ctx.fillStyle = rgba(C.a, 0.15 * P.intensity); ctx.fillRect(x + bw * 0.12, 0, bw * 0.76, h * 0.25);
      }
    },

    spotlights(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const n = Math.max(1, Math.round(4 * P.density));
      ctx.globalCompositeOperation = comp(C);
      for (let i = 0; i < n; i++) {
        const fx = W * (i + 0.5) / n, a = Math.sin(t * 0.5 * P.speed + i * 2.1 + P.seed);
        const tx = W / 2 + a * W * 0.45, ty = H * 0.95, r = W * 0.12 * P.size;
        const g = ctx.createRadialGradient(tx, ty, 0, tx, ty, r);
        g.addColorStop(0, rgba('#ffffff', 0.5 * P.intensity)); g.addColorStop(0.4, rgba(i % 2 ? C.b : C.a, 0.35 * P.intensity)); g.addColorStop(1, rgba(C.a, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(tx, ty, r, r * 0.35, 0, 0, TAU); ctx.fill();
        const g2 = ctx.createLinearGradient(fx, 0, tx, ty); g2.addColorStop(0, rgba(i % 2 ? C.b : C.a, 0.5 * P.intensity)); g2.addColorStop(1, rgba(i % 2 ? C.b : C.a, 0.04));
        ctx.fillStyle = g2; ctx.beginPath(); ctx.moveTo(fx - 8, 0); ctx.lineTo(fx + 8, 0); ctx.lineTo(tx + r, ty); ctx.lineTo(tx - r, ty); ctx.closePath(); ctx.fill();
      }
    },

    kaleido(ctx, W, H, t, P, C) {
      base(ctx, W, H, C);
      const u = U(W, H), arms = Math.max(3, Math.round(8 * P.density)), M = Math.hypot(W, H) / 2;
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(t * 0.08 * P.speed);
      ctx.globalCompositeOperation = comp(C); ctx.lineWidth = 2 * u;
      for (let k = 0; k < arms; k++) {
        ctx.rotate(TAU / arms);
        for (let j = 1; j < 8; j++) {
          const r = ((j / 8 + t * 0.05 * P.speed) % 1) * M, s = 40 * P.size * u * (r / M + 0.2);
          ctx.strokeStyle = rgba(j % 2 ? C.a : C.b, 0.55 * P.intensity * (1 - r / M));
          ctx.beginPath(); ctx.moveTo(r, -s); ctx.lineTo(r + s, 0); ctx.lineTo(r, s); ctx.lineTo(r - s, 0); ctx.closePath(); ctx.stroke();
        }
      }
      ctx.restore();
    }
  };

  // ---------------- the 50 templates ----------------
  // a/b/base/base2 use 'theme:<key>' to follow your chosen theme colours, or a fixed hex colour.
  const T = (id, name, r, p, cat) => ({ id, name, r, p: p || {}, cat: cat || 'Neon' });
  const TEMPLATES = [
    T('neon-beams', 'Neon beams', 'beams'),
    T('neon-beams-steep', 'Neon beams steep', 'beams', { angle: -50, density: 1.4 }),
    T('neon-beams-fast', 'Neon beams fast', 'beams', { speed: 2.2, size: 0.7, density: 2 }),
    T('gold-beams', 'Gold beams', 'beams', { a: '#ffd700', b: '#ff9f1a', base: '#0d0904', base2: '#2a1d07' }, 'Gold'),
    T('hex-pulse', 'Hex grid pulse', 'hexgrid'),
    T('hex-small', 'Hex honeycomb', 'hexgrid', { size: 0.55, density: 1.6 }),
    T('hex-gold', 'Gold hex', 'hexgrid', { a: '#c9a227', b: '#ffe28a', base: '#0d0904', base2: '#231805' }, 'Gold'),
    T('plexus', 'Plexus network', 'plexus'),
    T('plexus-dense', 'Plexus dense', 'plexus', { density: 1.8, size: 0.8 }),
    T('plexus-blue', 'Plexus blue', 'plexus', { a: '#00b0ff', b: '#ffffff', base: '#020a14', base2: '#06223d' }, 'Blue'),
    T('aurora', 'Aurora waves', 'aurora'),
    T('aurora-purple', 'Aurora purple', 'aurora', { a: '#7c4dff', b: '#ff2bd6', base: '#07020f', base2: '#1c0833' }, 'Purple'),
    T('aurora-light', 'Aurora light', 'aurora', { base: '#f2fbf7', base2: '#dff3ea' }, 'Light'),
    T('tunnel', 'Light tunnel', 'tunnel'),
    T('tunnel-twist', 'Twisting tunnel', 'tunnel', { angle: 40, density: 1.3 }),
    T('tunnel-red', 'Red tunnel', 'tunnel', { a: '#ff1744', b: '#ff6d00', base: '#120205', base2: '#3a0610' }, 'Red'),
    T('bokeh', 'Soft bokeh', 'bokeh'),
    T('bokeh-gold', 'Gold bokeh', 'bokeh', { a: '#ffd700', b: '#ffffff', base: '#0d0904', base2: '#2a1d07' }, 'Gold'),
    T('bokeh-light', 'Bokeh light', 'bokeh', { a: '#9be7c4', b: '#9fd8ff', base: '#ffffff', base2: '#eef6f2' }, 'Light'),
    T('bokeh-worship', 'Worship glow', 'bokeh', { a: '#ff9f1a', b: '#7c4dff', base: '#06020c', base2: '#1a0b24', size: 1.6, density: 0.8 }, 'Worship'),
    T('circuit', 'Circuit lines', 'circuit'),
    T('circuit-blue', 'Circuit blue', 'circuit', { a: '#00d5ff', b: '#2979ff', base: '#020a14', base2: '#04162a' }, 'Blue'),
    T('starfield', 'Starfield', 'starfield'),
    T('starfield-warp', 'Warp speed', 'starfield', { speed: 3, density: 1.5 }),
    T('starfield-white', 'Night sky', 'starfield', { a: '#ffffff', b: '#bbdefb', base: '#00040c', base2: '#03101f', speed: 0.3 }, 'Blue'),
    T('gradient', 'Slow gradient', 'gradient'),
    T('gradient-sunset', 'Sunset gradient', 'gradient', { a: '#ff6d00', b: '#ff2bd6', base: '#14030a', base2: '#2b0718' }, 'Warm'),
    T('gradient-light', 'Soft light gradient', 'gradient', { base: '#ffffff', base2: '#eef7f3' }, 'Light'),
    T('waves', 'Flowing lines', 'waves'),
    T('waves-gold', 'Gold silk', 'waves', { a: '#ffd700', b: '#fff3c4', base: '#0d0904', base2: '#1d1405', density: 1.5 }, 'Gold'),
    T('waves-light', 'Light silk', 'waves', { base: '#ffffff', base2: '#f0f6ff', a: '#2979ff', b: '#00b8d4' }, 'Light'),
    T('rings', 'Pulse rings', 'rings'),
    T('rings-dense', 'Sonar', 'rings', { density: 2, size: 0.5 }),
    T('grid3d', 'Retro grid', 'grid3d'),
    T('grid3d-synth', 'Synthwave', 'grid3d', { a: '#ff2bd6', b: '#ffab00', base: '#0a0214', base2: '#2b0a3d' }, 'Purple'),
    T('rays', 'Stage rays', 'rays'),
    T('rays-gold', 'Heavenly rays', 'rays', { a: '#ffe28a', b: '#ffffff', base: '#0d0904', base2: '#2a1d07', size: 1.4 }, 'Worship'),
    T('rain', 'Light rain', 'rain'),
    T('rain-code', 'Code rain', 'rain', { density: 2, size: 0.6, speed: 1.5 }),
    T('stripes', 'Moving stripes', 'stripes'),
    T('stripes-naija', 'Green-white stripes', 'stripes', { a: '#00c853', b: '#ffffff', base: '#01120a', base2: '#033d22' }, 'Green'),
    T('lowpoly', 'Low poly shimmer', 'lowpoly'),
    T('lowpoly-blue', 'Low poly blue', 'lowpoly', { a: '#2979ff', b: '#00d5ff', base: '#020a14', base2: '#06223d' }, 'Blue'),
    T('confetti', 'Celebration confetti', 'confetti', { a: '#ffd700', b: '#ff2bd6' }, 'Party'),
    T('confetti-brand', 'Confetti (theme colours)', 'confetti', {}, 'Party'),
    T('fog', 'Coloured fog', 'fog'),
    T('equalizer', 'Equalizer', 'equalizer', {}, 'Party'),
    T('spotlights', 'Sweeping spotlights', 'spotlights', {}, 'Party'),
    T('kaleido', 'Kaleidoscope', 'kaleido'),
    T('solid', 'Solid colour', 'solid', {}, 'Basic')
  ];

  const DEFAULT_COLORS = { a: 'theme:edge1', b: 'theme:edge2', base: 'theme:base', base2: 'theme:base2' };

  function findTemplate(id, custom) {
    if (custom && custom[id]) return custom[id];
    return TEMPLATES.find((x) => x.id === id) || TEMPLATES[0];
  }
  // Merge template defaults + user overrides into a ready-to-draw parameter set.
  function resolve(id, overrides, theme, custom) {
    const tpl = findTemplate(id, custom);
    const P = {};
    for (const k of Object.keys(PARAMS)) P[k] = PARAMS[k].def;
    Object.assign(P, DEFAULT_COLORS, tpl.p, overrides || {});
    const col = (v) => (typeof v === 'string' && v.startsWith('theme:') ? (theme[v.slice(6)] || '#000000') : v);
    const C = { a: col(P.a), b: col(P.b), base: col(P.base), base2: col(P.base2) };
    const lum = (h) => { const c = hexRgb(h); return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; };
    C.light = lum(C.base) > 0.55;
    for (const k of Object.keys(PARAMS)) P[k] = +P[k];
    return { tpl, P, C, draw: R[tpl.r] || R.solid };
  }

  // ---------------- one shared animation loop for all canvases ----------------
  const live = new Set();
  let running = false, fps = 30, maxFps = 30, lastFrame = 0;
  let slow = 0;
  function loop(now) {
    if (!live.size) { running = false; return; }   // nothing animating: the loop sleeps
    requestAnimationFrame(loop);
    if (now - lastFrame < 1000 / fps - 2) return;
    lastFrame = now;
    const t = now / 1000, t0 = performance.now();
    for (const r of live) r.frame(t);
    // a frame took longer than it may: draw less often until the computer keeps up
    const took = performance.now() - t0;
    slow = took > 1000 / fps * 0.7 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 8 && fps > 10) { fps = Math.max(10, fps - 5); slow = 0; }
  }

  class Renderer {
    constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.sig = ''; this.S = {}; this.r = null; }
    set(id, theme, overrides, custom) {
      const sig = JSON.stringify([id, theme, overrides, custom && custom[id], this.canvas.width, this.canvas.height]);
      if (sig === this.sig) return;
      this.sig = sig; this.S = {};
      this.r = resolve(id, overrides, theme || {}, custom);
    }
    frame(t, force) {
      // nothing to draw for a canvas nobody can see (hidden source, hidden panel, closed tab)
      if (!this.r || !this.canvas.isConnected) return;
      if (!force && (document.hidden || this.canvas.offsetParent === null)) return;
      const { P, C, draw } = this.r, W = this.canvas.width, H = this.canvas.height;
      this.ctx.save(); try { draw(this.ctx, W, H, t, P, C, this.S); } catch (e) { console.error(e); } this.ctx.restore();
    }
    start() { live.add(this); if (!running) { running = true; requestAnimationFrame(loop); } }
    stop() { live.delete(this); }
  }

  global.LedBackgrounds = { TEMPLATES, PARAMS, COLOR_PARAMS, DEFAULT_COLORS, RENDERERS: Object.keys(R), Renderer, resolve, findTemplate, setFps: (f) => { if (f !== maxFps) { maxFps = f; fps = f; } }, getFps: () => fps };
})(typeof window !== 'undefined' ? window : globalThis);
