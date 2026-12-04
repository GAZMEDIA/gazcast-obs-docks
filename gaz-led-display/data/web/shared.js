/* LED Zones for OBS — shared code (layout, config, obs-websocket client)
 * Used by display.html (browser source) and control.html (custom dock).
 */
(function (global) {
  'use strict';

  const APP = 'ledzones';
  const SLOT = 'ledzones-config';
  const PRESET_SLOT = 'ledzones-presets';

  // ---------- Colour palette shown in the control panel ----------
  const PALETTE = [
    '#19ff9c', '#00e676', '#7CFC00', '#00d5ff', '#00b0ff', '#2979ff',
    '#7c4dff', '#d500f9', '#ff2bd6', '#ff1744', '#ff6d00', '#ffab00',
    '#ffd700', '#d4af37', '#ffffff', '#cfd8dc', '#008751', '#0a3d2a',
    '#111111', '#003366'
  ];

  // ---------- Theme presets ----------
  const THEMES = {
    'neon-green':  { label: 'Neon Green (dark)', mode: 'dark',  base: '#02100b', base2: '#06261b', edge1: '#19ff9c', edge2: '#00d5ff', accent: '#19ff9c', text: '#ffffff', panel: '#03140e' },
    'royal-gold':  { label: 'Royal Gold (dark)', mode: 'dark',  base: '#0d0904', base2: '#2a1d07', edge1: '#ffd700', edge2: '#ff9f1a', accent: '#ffcc33', text: '#fff8e6', panel: '#140e05' },
    'ice-blue':    { label: 'Ice Blue (dark)',   mode: 'dark',  base: '#020a14', base2: '#06223d', edge1: '#00d5ff', edge2: '#7c4dff', accent: '#4fc3f7', text: '#ffffff', panel: '#04101e' },
    'crimson':     { label: 'Crimson (dark)',    mode: 'dark',  base: '#120205', base2: '#3a0610', edge1: '#ff1744', edge2: '#ff6d00', accent: '#ff5252', text: '#ffffff', panel: '#180307' },
    'naija':       { label: 'Green-White-Green', mode: 'dark',  base: '#01120a', base2: '#033d22', edge1: '#00c853', edge2: '#ffffff', accent: '#00e676', text: '#ffffff', panel: '#021a0e' },
    'light-mint':  { label: 'Light Mint',        mode: 'light', base: '#eef7f3', base2: '#cdeee0', edge1: '#00b36b', edge2: '#00a3cc', accent: '#00995c', text: '#0b2a1f', panel: '#ffffff' },
    'light-pearl': { label: 'Light Pearl & Gold',mode: 'light', base: '#f7f5f0', base2: '#e9e2d0', edge1: '#c9a227', edge2: '#8a6d1d', accent: '#b8901a', text: '#2b2210', panel: '#ffffff' },
    'light-sky':   { label: 'Light Sky',         mode: 'light', base: '#f0f6ff', base2: '#d6e6ff', edge1: '#2979ff', edge2: '#00b8d4', accent: '#1e63d6', text: '#0d1f3c', panel: '#ffffff' }
  };

  // Zone content types
  const MODES = {
    logo: 'Logo / emblem',
    title: 'Title text',
    lyrics: 'Lyrics',
    template: 'Video template (animated)',
    video: 'Video file',
    image: 'Image',
    obs: 'OBS source (camera, NDI, media, scene)',
    empty: 'Empty panel'
  };

  function defaultZone(mode) {
    return {
      mode: mode,          // see MODES
      template: 'neon-beams',
      tplParams: {},
      image: '',           // path / URL / data URL
      video: '',
      title: 'WELCOME',
      subtitle: '',
      caption: '',
      obsSource: '',
      fit: 'cover',        // cover | contain | stretch
      logoScale: 80,       // % of zone width
      spotlight: true,
      textScale: 100,
      panelOpacity: 70,    // % how much the panel darkens/lightens the background
      lastMedia: 'video'   // what "video" means for this zone in one-click layouts
    };
  }

  function defaultConfig() {
    const t = THEMES['neon-green'];
    return {
      version: 1,
      sceneName: 'LED Wall',
      canvas: { w: 1920, h: 1080 },   // the LED wall's own pixel size
      offset: { x: 0, y: 0 },         // where the wall sits inside the OBS output (LED processors usually map from top-left)
      obsItems: {},                   // scene items the panel manages, per zone
      layout: {
        side: 24,          // each side zone, % of usable width
        gap: 14,           // px between zones
        padding: 18,       // px outer margin
        radius: 26,        // px corner radius of frames
        border: 5,         // px border thickness
        inset: 10          // px between border and content
      },
      theme: Object.assign({
        preset: 'neon-green',
        background: 'neon-beams',   // template id, or '_video' / '_image'
        bgParams: {},               // your edits to the background template
        bgVideo: '',
        bgImage: '',
        bgIntensity: 100,  // %
        glow: 100,         // %
        speed: 100,        // %
        sweep: true,       // light travelling around frames
        shine: true,       // diagonal shine across panels
        corners: true,     // geometric corner accents
        font: 'Segoe UI'
      }, t),
      customTemplates: {},   // templates you saved from the editor
      lyrics: {
        songs: [{ title: 'Sample song', text: 'Amazing grace, how sweet the sound\nThat saved a wretch like me\n\nI once was lost, but now am found\nWas blind but now I see' }],
        song: 0, slide: 0, blank: false,
        linesPerSlide: 0,      // 0 = split on blank lines
        sideMode: 'same',      // same | split (left gets first half of the slide, right the second)
        font: 'Segoe UI', size: 100, color: '#ffffff', highlight: '', uppercase: false,
        align: 'center', box: false, boxColor: '#000000', boxOpacity: 45, shadow: true, fade: true,
        source: 'auto',        // auto (GazPresenter when found, else my songs) | gaz | local
        gaz: { on: false, name: '', title: '', text: '', reference: '', blank: false, index: -1, count: 0 }
      },
      ndi: { outputName: 'LED Wall' },
      output: { perf: 'auto' },   // auto | smooth (laptops) | lite (no graphics card) | quality
      zones: {
        left: Object.assign(defaultZone('logo'), { title: '' }),
        center: Object.assign(defaultZone('title'), { title: 'WELCOME', subtitle: 'Live event' }),
        right: Object.assign(defaultZone('logo'), { title: '' })
      }
    };
  }

  function deepMerge(base, over) {
    if (!over || typeof over !== 'object') return base;
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    for (const k of Object.keys(over)) {
      const v = over[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object') out[k] = deepMerge(base[k], v);
      else out[k] = v;
    }
    return out;
  }

  function normalizeConfig(cfg) { return deepMerge(defaultConfig(), cfg || {}); }

  // ---------- Layout ----------
  // Returns pixel rectangles of each zone (outer frame) and its content area.
  function computeZones(cfg) {
    const W = +cfg.canvas.w, H = +cfg.canvas.h, L = cfg.layout;
    const pad = +L.padding, gap = +L.gap;
    const avail = Math.max(10, W - 2 * pad - 2 * gap);
    const sideW = Math.round(avail * Math.min(45, Math.max(5, +L.side)) / 100);
    const centerW = avail - 2 * sideW;
    const y = pad, h = H - 2 * pad;
    const ins = +L.border + +L.inset;
    const mk = (x, w) => ({
      x, y, w, h,
      inner: { x: x + ins, y: y + ins, w: Math.max(1, w - 2 * ins), h: Math.max(1, h - 2 * ins) },
      innerRadius: Math.max(0, +L.radius - ins)
    });
    return {
      left: mk(pad, sideW),
      center: mk(pad + sideW + gap, centerW),
      right: mk(pad + sideW + gap + centerW + gap, sideW)
    };
  }

  // Compute an OBS scene-item transform that places a source of size sw×sh into rect r.
  function fitTransform(sw, sh, r, fit) {
    const t = {
      alignment: 5, rotation: 0, boundsType: 'OBS_BOUNDS_NONE',
      cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0,
      positionX: r.x, positionY: r.y, scaleX: 1, scaleY: 1
    };
    if (!sw || !sh) return null;
    if (fit === 'stretch') {
      t.scaleX = r.w / sw; t.scaleY = r.h / sh;
    } else if (fit === 'contain') {
      const s = Math.min(r.w / sw, r.h / sh);
      t.scaleX = t.scaleY = s;
      t.positionX = r.x + (r.w - sw * s) / 2;
      t.positionY = r.y + (r.h - sh * s) / 2;
    } else { // cover: scale up, crop the overflow
      const s = Math.max(r.w / sw, r.h / sh);
      const vw = r.w / s, vh = r.h / s;
      const cx = Math.max(0, Math.floor((sw - vw) / 2));
      const cy = Math.max(0, Math.floor((sh - vh) / 2));
      t.cropLeft = t.cropRight = cx;
      t.cropTop = t.cropBottom = cy;
      t.scaleX = r.w / (sw - 2 * cx);
      t.scaleY = r.h / (sh - 2 * cy);
    }
    return t;
  }

  // Turn "C:\folder\file.png" into a URL the browser can load.
  function toUrl(p) {
    if (!p) return '';
    p = String(p).trim().replace(/^"(.*)"$/, '$1');
    if (/^(https?:|data:|blob:)/i.test(p)) return p;
    // pages served by the plugin (http://) may not open file:/// links: the plugin hands the file over
    const pi = pluginInfo();
    if (pi) {
      let path = '';
      if (/^file:/i.test(p)) { try { path = decodeURIComponent(new URL(p).pathname).replace(/^\/([a-zA-Z]:)/, '$1'); } catch (e) {} }
      else if (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/')) path = p;
      if (path) return pi.base + '/api/media?token=' + encodeURIComponent(pi.token) + '&path=' + encodeURIComponent(path);
    }
    if (/^file:/i.test(p)) return p;
    if (/^[a-zA-Z]:[\\/]/.test(p)) return 'file:///' + encodeURI(p.replace(/\\/g, '/'));
    if (p.startsWith('\\\\')) return 'file:' + encodeURI(p.replace(/\\/g, '/'));
    if (p.startsWith('/')) return 'file://' + encodeURI(p);
    return p; // relative to the html file (e.g. assets/emblem.svg)
  }

  // ---------- SHA-256 (for obs-websocket auth; works without crypto.subtle) ----------
  function sha256(bytes) {
    const K = new Uint32Array([
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
    const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
    const l = bytes.length, nb = ((l + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(nb); m.set(bytes); m[l] = 0x80;
    const bits = l * 8; const dv = new DataView(m.buffer);
    dv.setUint32(nb - 4, bits >>> 0); dv.setUint32(nb - 8, Math.floor(bits / 4294967296));
    const w = new Uint32Array(64);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < nb; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = r(w[i-15],7) ^ r(w[i-15],18) ^ (w[i-15] >>> 3);
        const s1 = r(w[i-2],17) ^ r(w[i-2],19) ^ (w[i-2] >>> 10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0;
      }
      let [a,b,c,d,e,f,g,h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e,6) ^ r(e,11) ^ r(e,25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((r(a,2) ^ r(a,13) ^ r(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0]+=a; H[1]+=b; H[2]+=c; H[3]+=d; H[4]+=e; H[5]+=f; H[6]+=g; H[7]+=h;
    }
    const out = new Uint8Array(32); const odv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) odv.setUint32(i * 4, H[i]);
    return out;
  }
  const utf8 = (s) => new TextEncoder().encode(s);
  const b64 = (u8) => { let s = ''; for (const c of u8) s += String.fromCharCode(c); return btoa(s); };
  function obsAuth(password, salt, challenge) {
    const secret = b64(sha256(utf8(password + salt)));
    return b64(sha256(utf8(secret + challenge)));
  }

  // ---------- Minimal obs-websocket v5 client ----------
  class ObsClient {
    constructor(opts) {
      this.host = opts.host || '127.0.0.1';
      this.port = opts.port || 4455;
      this.password = opts.password || '';
      this.subs = opts.eventSubscriptions == null ? 1 : opts.eventSubscriptions;
      this.ws = null; this.pending = new Map(); this.handlers = {}; this.id = 0;
      this.connected = false;
    }
    on(ev, cb) { (this.handlers[ev] = this.handlers[ev] || []).push(cb); }
    emit(ev, data) { (this.handlers[ev] || []).forEach((cb) => { try { cb(data); } catch (e) { console.error(e); } }); }
    connect() {
      return new Promise((resolve, reject) => {
        let settled = false;
        const fail = (e) => { if (!settled) { settled = true; reject(e); } };
        try { this.ws = new WebSocket('ws://' + this.host + ':' + this.port); }
        catch (e) { return fail(e); }
        this.ws.onerror = () => fail(new Error('Cannot reach OBS WebSocket at ' + this.host + ':' + this.port));
        this.ws.onclose = (e) => {
          const was = this.connected; this.connected = false;
          for (const p of this.pending.values()) p.reject(new Error('Connection closed'));
          this.pending.clear();
          if (e.code === 4009) fail(new Error('Wrong OBS WebSocket password'));
          else fail(new Error('Connection closed (' + e.code + ')'));
          if (was) this.emit('close', e);
        };
        this.ws.onmessage = (msg) => {
          let m; try { m = JSON.parse(msg.data); } catch (e) { return; }
          const d = m.d || {};
          if (m.op === 0) {
            const ident = { rpcVersion: 1, eventSubscriptions: this.subs };
            if (d.authentication) ident.authentication = obsAuth(this.password, d.authentication.salt, d.authentication.challenge);
            this.ws.send(JSON.stringify({ op: 1, d: ident }));
          } else if (m.op === 2) {
            this.connected = true; settled = true; resolve(this); this.emit('open');
          } else if (m.op === 5) {
            this.emit(d.eventType, d.eventData || {});
          } else if (m.op === 7) {
            const p = this.pending.get(d.requestId); if (!p) return;
            this.pending.delete(d.requestId);
            if (d.requestStatus && d.requestStatus.result) p.resolve(d.responseData || {});
            else p.reject(new Error(d.requestType + ': ' + ((d.requestStatus && d.requestStatus.comment) || 'failed') + ' (' + (d.requestStatus && d.requestStatus.code) + ')'));
          }
        };
      });
    }
    call(requestType, requestData) {
      if (!this.ws || !this.connected) return Promise.reject(new Error('Not connected to OBS'));
      const requestId = 'r' + (++this.id);
      return new Promise((resolve, reject) => {
        this.pending.set(requestId, { resolve, reject });
        this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData: requestData || {} } }));
        setTimeout(() => { if (this.pending.has(requestId)) { this.pending.delete(requestId); reject(new Error(requestType + ' timed out')); } }, 8000);
      });
    }
    close() { try { this.ws && this.ws.close(); } catch (e) {} }
  }

  // ---------- GAZ LED Display plugin: the same calls over the plugin's own local server ----------
  // Pages served by the plugin (http://127.0.0.1:<port>/…?token=…) talk to it
  // directly: no OBS WebSocket to switch on and no password.
  function pluginInfo() {
    try {
      if (!/^https?:$/.test(location.protocol)) return null;
      const token = new URLSearchParams(location.search).get('token');
      return token ? { base: location.origin, token } : null;
    } catch (e) { return null; }
  }
  // Waits at most ms for a request, so a busy or missing OBS never leaves a page hanging.
  async function fetchWithin(url, opts, ms) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ac ? setTimeout(() => ac.abort(), ms) : 0;
    try { return await fetch(url, Object.assign({ cache: 'no-store' }, opts || {}, ac ? { signal: ac.signal } : {})); }
    catch (e) { throw new Error(e && e.name === 'AbortError' ? 'OBS took too long to answer' : 'GAZ LED Display is not running in OBS'); }
    finally { if (t) clearTimeout(t); }
  }
  // Pages ask the plugin for news a few times a second instead of keeping a
  // connection open: OBS's browser sources and docks share 6 connections to
  // the plugin, and open streams used them all up.
  class PluginClient {
    constructor(opts) {
      const info = pluginInfo() || {};
      this.base = (opts && opts.base) || info.base; this.token = (opts && opts.token) || info.token;
      this.handlers = {}; this.connected = false; this.plugin = true;
      this.every = (opts && opts.every) || 400; this.seq = 0; this.misses = 0; this.timer = 0;
    }
    on(ev, cb) { (this.handlers[ev] = this.handlers[ev] || []).push(cb); }
    emit(ev, data) { (this.handlers[ev] || []).forEach((cb) => { try { cb(data); } catch (e) { console.error(e); } }); }
    async connect() {
      const r = await fetchWithin(this.base + '/api/hello?token=' + encodeURIComponent(this.token), {}, 5000);
      if (!r.ok) throw new Error('GAZ LED Display refused the connection (' + r.status + ')');
      this.info = await r.json();
      this.seq = +this.info.seq || 0; this.misses = 0; this.connected = true;
      this.schedule();
      this.emit('open');
      return this;
    }
    schedule() { clearTimeout(this.timer); if (this.connected) this.timer = setTimeout(() => this.poll(), document.hidden ? this.every * 4 : this.every); }
    async poll() {
      if (!this.connected) return;
      try {
        const r = await fetchWithin(this.base + '/api/poll?since=' + this.seq + '&token=' + encodeURIComponent(this.token), {}, 6000);
        if (!r.ok) throw new Error('poll ' + r.status);
        const j = await r.json();
        this.misses = 0;
        if (j.reset) { this.seq = +j.seq || 0; this.emit('resync', {}); }
        else {
          for (const ev of j.events || []) if (ev && ev.eventType) this.emit(ev.eventType, ev.eventData || {});
          this.seq = Math.max(this.seq, +j.seq || 0);
        }
      } catch (e) {
        // three misses in a row: OBS closed or the plugin stopped; the page reconnects
        if (++this.misses >= 3 && this.connected) { this.connected = false; clearTimeout(this.timer); this.emit('close', {}); return; }
      }
      this.schedule();
    }
    async call(requestType, requestData) {
      if (!this.connected) throw new Error('Not connected to GAZ LED Display');
      const body = JSON.stringify({ requestType, requestData: requestData || {} });
      const r = await fetchWithin(this.base + '/api/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gaz-Token': this.token }, body }, 15000);
      const j = await r.json().catch(() => ({ ok: false, error: 'Bad answer (' + r.status + ')' }));
      if (!j.ok) throw new Error(j.error || 'Request failed');
      return j.responseData || {};
    }
    close() { this.connected = false; clearTimeout(this.timer); }
  }

  // ---------- Lyrics ----------
  function songSlides(text, linesPerSlide) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const n = +linesPerSlide || 0;
    if (n > 0) {
      const flat = lines.map((l) => l.trim()).filter(Boolean), out = [];
      for (let i = 0; i < flat.length; i += n) out.push(flat.slice(i, i + n));
      return out;
    }
    const out = []; let cur = [];
    for (const l of lines) { if (l.trim()) cur.push(l.trim()); else if (cur.length) { out.push(cur); cur = []; } }
    if (cur.length) out.push(cur);
    return out;
  }
  // Lines a given zone should show right now.
  // Are the lyrics coming from GazPresenter right now?
  function fromGaz(L) { return !!(L && L.source !== 'local' && L.gaz && L.gaz.on); }
  function lyricsFor(cfg, zoneKey) {
    const L = cfg.lyrics; if (!L) return [];
    let slide;
    if (fromGaz(L)) {
      const g = L.gaz; if (g.blank) return [];
      slide = String(g.text || '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
      if (g.reference && slide.length) slide.push(g.reference);
    } else {
      if (L.blank) return [];
      const song = L.songs[L.song]; if (!song) return [];
      slide = songSlides(song.text, L.linesPerSlide)[L.slide] || [];
    }
    const sides = ['left', 'right'].filter((k) => cfg.zones[k].mode === 'lyrics');
    if (L.sideMode === 'split' && zoneKey !== 'center' && sides.length === 2) {
      const half = Math.ceil(slide.length / 2);
      return zoneKey === 'left' ? slide.slice(0, half) : slide.slice(half);
    }
    return slide;
  }

  // ---------- One-click layouts ----------
  function media(z) { return z.lastMedia === 'obs' && z.obsSource ? 'obs' : (z.lastMedia === 'template' ? 'template' : (z.video ? 'video' : (z.obsSource ? 'obs' : 'template'))); }
  const LAYOUTS = {
    'logos-title':     { label: 'Logos + title',               set: { left: 'logo', center: 'title', right: 'logo' } },
    'logos-video':     { label: 'Logos + video centre',        set: { left: 'logo', center: 'media', right: 'logo' } },
    'lyrics-sides':    { label: 'Video centre + lyrics sides', set: { left: 'lyrics', center: 'media', right: 'lyrics' } },
    'lyrics-centre':   { label: 'Video sides + lyrics centre', set: { left: 'media', center: 'lyrics', right: 'media' } },
    'lyrics-all':      { label: 'Lyrics everywhere',           set: { left: 'lyrics', center: 'lyrics', right: 'lyrics' } },
    'video-all':       { label: 'Video on all three',          set: { left: 'media', center: 'media', right: 'media' } },
    'logos-lyrics':    { label: 'Logos + lyrics centre',       set: { left: 'logo', center: 'lyrics', right: 'logo' } },
    'templates':       { label: 'Animated templates only',     set: { left: 'template', center: 'template', right: 'template' } }
  };
  function applyLayout(cfg, id) {
    const L = LAYOUTS[id]; if (!L) return cfg;
    for (const k of Object.keys(L.set)) { const z = cfg.zones[k]; z.mode = L.set[k] === 'media' ? media(z) : L.set[k]; }
    return cfg;
  }

  // How hard the wall works. scale: canvas pixels per wall pixel; fps: animation frames a second.
  // Only the animated backgrounds and templates get lighter: videos, lyrics, camera and text stay sharp.
  const PERF = {
    quality: { output: { scale: 1, fps: 30 }, preview: { scale: 0.4, fps: 15 } },
    smooth:  { output: { scale: 0.5, fps: 20 }, preview: { scale: 0.25, fps: 8 } },
    lite:    { output: { scale: 0.35, fps: 15 }, preview: { scale: 0.2, fps: 5 } }   // no graphics card
  };
  // weak: '' (strong PC), 'smooth' (laptop, older PC) or 'lite' (no graphics card)
  function perfMode(cfg, weak) {
    const m = cfg && cfg.output && cfg.output.perf;
    if (m === 'smooth' || m === 'quality' || m === 'lite') return m;
    return weak === 'lite' ? 'lite' : weak ? 'smooth' : 'quality';
  }
  // What this computer can do, from inside the page. OBS draws its browser
  // sources in software when there is no graphics card or when "Browser Source
  // Hardware Acceleration" is off; WebGL then reports a software renderer.
  let weakCache = null;
  function detectWeak() {
    if (weakCache !== null) return weakCache;
    let weak = '';
    try {
      const cv = document.createElement('canvas');
      const gl = cv.getContext('webgl') || cv.getContext('experimental-webgl');
      if (!gl) weak = 'lite';
      else {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
        if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) weak = 'lite';
        const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
      }
    } catch (e) { weak = 'lite'; }
    if (!weak) {
      const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 8;
      const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 8;
      if (cores <= 4 || mem < 8) weak = 'smooth';
    }
    return (weakCache = weak);
  }

  global.LedZones = {
    PERF, perfMode, detectWeak,
    MODES, LAYOUTS, applyLayout, songSlides, lyricsFor, fromGaz,
    APP, SLOT, PRESET_SLOT, PALETTE, THEMES,
    defaultConfig, defaultZone, normalizeConfig, deepMerge, computeZones, fitTransform, toUrl,
    sha256, obsAuth, ObsClient, PluginClient, pluginInfo
  };
})(typeof window !== 'undefined' ? window : globalThis);
