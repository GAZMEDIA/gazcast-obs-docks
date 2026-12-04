/* GAZ LED Studio — shared code: the wall's settings, layout, layers, presets and lyrics.
 * Used by wall.html (the LED output and the preview) and control.html (the app window).
 * Started from GAZ LED Display for OBS, so its settings files import as they are.
 */
(function (global) {
  'use strict';

  const APP = 'ledzones';  // kept from the OBS plugin, so exported settings match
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
    camera: 'Camera (live)',
    span: 'Span background (shows through)',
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
      offset: { x: 0, y: 0 },         // where the wall sits on the output screen (LED processors usually map from top-left)
      // the LED output window
      output: { display: '', scale: 'fit', windowed: false, perf: 'auto' },   // perf: auto | smooth (laptops) | quality   // scale: fit (fill the screen) | pixel (1:1 at X/Y)
      // the layers, bottom to top
      layers: {
        background: { on: true, opacity: 100 },    // the span background: one picture across the whole wall
        camera: { on: true, opacity: 100 },        // a live camera, in camera zones or across the wall
        content: { on: true, opacity: 100 },       // the three zones: logos, titles, lyrics, videos…
        cover: { on: true, opacity: 100 },         // frames, edges, captions and an optional overlay picture
        announce: { on: false, opacity: 100 }      // a ticker or banner across the wall
      },
      camera: { device: '', label: '', span: false, fit: 'cover', mirror: false, width: 1920, height: 1080 },
      cover: { image: '', fit: 'stretch' },
      announce: {
        text: 'Welcome to our service\nYou are blessed',
        style: 'ticker',       // ticker (scrolls) | banner (one line at a time)
        position: 'bottom',    // bottom | top
        height: 10,            // % of the wall height
        speed: 100, every: 6,  // ticker speed %, banner seconds per line
        font: 'Segoe UI', color: '#ffffff', bg: '#000000', bgOpacity: 75, size: 100, accent: true
      },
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
      partitions: threeParts(24),   // the wall's zones (see below)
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

  // ---------- The wall's partitions (zones) ----------
  // The wall is split into partitions you design: 1, 2, 3 … 20 of them, any sizes.
  // Each is { id, name, x, y, w, h } in % of the wall inside the outer margin.
  // The classic three keep the ids left / center / right, so older settings still fit.
  const MAX_PARTS = 20;
  const round = (v) => Math.round(v * 100) / 100;
  function threeParts(side) {
    const s = Math.min(45, Math.max(5, +side || 24));
    return [
      { id: 'left', name: 'Left', x: 0, y: 0, w: s, h: 100 },
      { id: 'center', name: 'Centre', x: s, y: 0, w: round(100 - 2 * s), h: 100 },
      { id: 'right', name: 'Right', x: round(100 - s), y: 0, w: s, h: 100 }
    ];
  }
  let idSeq = 0;
  function newPartId() { return 'p' + Date.now().toString(36) + (idSeq++).toString(36); }
  // equal columns, with names that read well
  function columns(n, widths) {
    n = Math.max(1, Math.min(MAX_PARTS, Math.round(+n) || 1));
    const ws = widths && widths.length === n ? widths : Array.from({ length: n }, () => 100 / n);
    const sum = ws.reduce((a, b) => a + b, 0);
    const names = n === 1 ? ['Full wall'] : n === 2 ? ['Left', 'Right'] : n === 3 ? ['Left', 'Centre', 'Right'] : null;
    const ids = n === 3 ? ['left', 'center', 'right'] : null;
    let x = 0;
    return ws.map((w, i) => {
      const part = { id: ids ? ids[i] : 'col' + (i + 1), name: names ? names[i] : 'Zone ' + (i + 1), x: round(x), y: 0, w: round(w * 100 / sum), h: 100 };
      x += w * 100 / sum;
      return part;
    });
  }
  // ready-made walls for the designer
  const WALLS = {
    '1': { label: '1', make: () => columns(1) },
    '2': { label: '2', make: () => columns(2) },
    '3': { label: '3 (wide centre)', make: () => threeParts(24) },
    '3eq': { label: '3 equal', make: () => columns(3) },
    '4': { label: '4', make: () => columns(4) },
    '5': { label: '5 (big centre)', make: () => columns(5, [12, 12, 52, 12, 12]) },
    '6': { label: '6', make: () => columns(6) },
    '8': { label: '8', make: () => columns(8) },
    '10': { label: '10', make: () => columns(10) },
    'grid4': { label: '2 × 2 grid', make: () => [
      { id: 'tl', name: 'Top left', x: 0, y: 0, w: 50, h: 50 }, { id: 'tr', name: 'Top right', x: 50, y: 0, w: 50, h: 50 },
      { id: 'bl', name: 'Bottom left', x: 0, y: 50, w: 50, h: 50 }, { id: 'br', name: 'Bottom right', x: 50, y: 50, w: 50, h: 50 }] },
    'centre-stack': { label: 'Centre + top/bottom sides', make: () => [
      { id: 'lt', name: 'Left top', x: 0, y: 0, w: 24, h: 50 }, { id: 'lb', name: 'Left bottom', x: 0, y: 50, w: 24, h: 50 },
      { id: 'center', name: 'Centre', x: 24, y: 0, w: 52, h: 100 },
      { id: 'rt', name: 'Right top', x: 76, y: 0, w: 24, h: 50 }, { id: 'rb', name: 'Right bottom', x: 76, y: 50, w: 24, h: 50 }] }
  };
  function cleanParts(list, side) {
    let parts = Array.isArray(list) ? list : [];
    const seen = new Set();
    parts = parts.filter((p) => p && p.id && !seen.has(p.id) && seen.add(p.id)).slice(0, MAX_PARTS).map((p) => {
      const x = Math.max(0, Math.min(99, +p.x || 0)), y = Math.max(0, Math.min(99, +p.y || 0));
      return { id: String(p.id), name: String(p.name || 'Zone'), x, y, w: Math.max(1, Math.min(100 - x, +p.w || 1)), h: Math.max(1, Math.min(100 - y, +p.h || 1)) };
    });
    return parts.length ? parts : threeParts(side);
  }
  // settings for any partition that has none yet
  function ensureZones(c) {
    for (const p of c.partitions) {
      if (!c.zones[p.id]) c.zones[p.id] = Object.assign(defaultZone('logo'), { title: '' });
      const z = c.zones[p.id] = Object.assign(defaultZone(c.zones[p.id].mode || 'logo'), c.zones[p.id]);
      if (!MODES[z.mode]) z.mode = z.mode === 'obs' ? 'camera' : 'empty';
      if (z.lastMedia === 'obs') z.lastMedia = 'camera';
      delete z.obsSource;
    }
    return c;
  }

  // Settings from GAZ LED Display for OBS (or an older version) become this app's settings
  function normalizeConfig(cfg) {
    const c = deepMerge(defaultConfig(), cfg || {});
    c.partitions = cleanParts(cfg && cfg.partitions, c.layout.side);
    ensureZones(c);
    delete c.obsItems; delete c.sceneName; delete c.ndi;
    return c;
  }
  const zoneIds = (cfg) => cfg.partitions.map((p) => p.id);

  // Which partitions are "the centre" (the biggest, nearest the middle) and which sit left or right of it.
  // One-click layouts and presets use this, so they work on any wall design.
  function roles(cfg) {
    const ps = cfg.partitions, out = {};
    if (!ps.length) return out;
    const area = (p) => p.w * p.h, mid = (p) => p.x + p.w / 2;
    const big = Math.max(...ps.map(area));
    const cand = ps.filter((p) => area(p) >= big * 0.99);
    const dist = Math.min(...cand.map((p) => Math.abs(mid(p) - 50)));
    const centre = cand.filter((p) => Math.abs(mid(p) - 50) <= dist + 1);
    const cx = centre.reduce((a, p) => a + mid(p), 0) / centre.length;
    for (const p of ps) out[p.id] = centre.includes(p) ? 'center' : (mid(p) < cx ? 'left' : 'right');
    return out;
  }
  function setZoneMode(cfg, id, m) {
    const z = cfg.zones[id]; if (!z || !MODES[m]) return;
    z.mode = m;
    if (m === 'video' || m === 'camera' || m === 'template' || m === 'span') z.lastMedia = m;
  }
  // a { left, center, right } plan applied by role to every partition
  function applyByRole(cfg, plan, pick) {
    const r = roles(cfg);
    for (const id of zoneIds(cfg)) {
      const want = plan[id] != null ? plan[id] : plan[r[id]];
      if (want == null) continue;
      setZoneMode(cfg, id, pick ? pick(cfg.zones[id], want) : want);
    }
    return cfg;
  }

  // ---------- Layout ----------
  // Returns pixel rectangles of each partition (outer frame) and its content area, keyed by id.
  function computeZones(cfg) {
    const W = +cfg.canvas.w, H = +cfg.canvas.h, L = cfg.layout;
    const pad = +L.padding, gap = +L.gap;
    const AW = Math.max(10, W - 2 * pad), AH = Math.max(10, H - 2 * pad);
    const ins = +L.border + +L.inset;
    const out = {};
    cfg.partitions.forEach((p, i) => {
      // the gap sits only between partitions, and equal % make equal sizes
      const x1 = pad + (AW + gap) * p.x / 100, x2 = pad + (AW + gap) * (p.x + p.w) / 100 - gap;
      const y1 = pad + (AH + gap) * p.y / 100, y2 = pad + (AH + gap) * (p.y + p.h) / 100 - gap;
      const x = Math.round(x1), y = Math.round(y1), w = Math.max(2, Math.round(x2) - x), h = Math.max(2, Math.round(y2) - y);
      const r = Math.max(0, Math.min(+L.radius, w / 2, h / 2));
      out[p.id] = {
        x, y, w, h, index: i, name: p.name, radius: r,
        inner: { x: x + ins, y: y + ins, w: Math.max(1, w - 2 * ins), h: Math.max(1, h - 2 * ins) },
        innerRadius: Math.max(0, r - ins)
      };
    });
    return out;
  }

  // Turn "C:\folder\file.png" into a URL the browser can load.
  function toUrl(p) {
    if (!p) return '';
    p = String(p).trim().replace(/^"(.*)"$/, '$1');
    if (/^(https?:|file:|data:|blob:)/i.test(p)) return p;
    if (/^[a-zA-Z]:[\\/]/.test(p)) return 'file:///' + encodeURI(p.replace(/\\/g, '/'));
    if (p.startsWith('\\\\')) return 'file:' + encodeURI(p.replace(/\\/g, '/'));
    if (p.startsWith('/')) return 'file://' + encodeURI(p);
    return p; // relative to the html file (e.g. assets/emblem.svg)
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
    // split: the side lyric zones share the lines, left to right
    if (L.sideMode === 'split' && cfg.partitions) {
      const r = roles(cfg);
      const sides = cfg.partitions.filter((p) => r[p.id] !== 'center' && cfg.zones[p.id] && cfg.zones[p.id].mode === 'lyrics')
        .sort((a, b) => a.x - b.x || a.y - b.y).map((p) => p.id);
      const at = sides.indexOf(zoneKey);
      if (sides.length >= 2 && at >= 0) {
        const per = Math.ceil(slide.length / sides.length);
        return slide.slice(at * per, at * per + per);
      }
    }
    return slide;
  }

  // ---------- One-click layouts ----------
  function media(z) { return z.lastMedia === 'camera' ? 'camera' : (z.lastMedia === 'template' ? 'template' : (z.lastMedia === 'span' ? 'span' : (z.video ? 'video' : 'template'))); }
  const LAYOUTS = {
    'logos-title':     { label: 'Logos + title',               set: { left: 'logo', center: 'title', right: 'logo' } },
    'logos-video':     { label: 'Logos + video centre',        set: { left: 'logo', center: 'media', right: 'logo' } },
    'lyrics-sides':    { label: 'Video centre + lyrics sides', set: { left: 'lyrics', center: 'media', right: 'lyrics' } },
    'lyrics-centre':   { label: 'Video sides + lyrics centre', set: { left: 'media', center: 'lyrics', right: 'media' } },
    'lyrics-all':      { label: 'Lyrics everywhere',           set: { left: 'lyrics', center: 'lyrics', right: 'lyrics' } },
    'video-all':       { label: 'Video everywhere',          set: { left: 'media', center: 'media', right: 'media' } },
    'logos-lyrics':    { label: 'Logos + lyrics centre',       set: { left: 'logo', center: 'lyrics', right: 'logo' } },
    'templates':       { label: 'Animated templates only',     set: { left: 'template', center: 'template', right: 'template' } },
    'span-all':        { label: 'Span background everywhere', set: { left: 'span', center: 'span', right: 'span' } },
    'span-lyrics':     { label: 'Span background + lyrics centre', set: { left: 'span', center: 'lyrics', right: 'span' } },
    'camera-lyrics':   { label: 'Camera centre + lyrics sides', set: { left: 'lyrics', center: 'camera', right: 'lyrics' } },
    'camera-logos':    { label: 'Camera centre + logos',        set: { left: 'logo', center: 'camera', right: 'logo' } }
  };
  function applyLayout(cfg, id) {
    const L = LAYOUTS[id]; if (!L) return cfg;
    return applyByRole(cfg, L.set, (z, want) => (want === 'media' ? media(z) : want));
  }

  // ---------- Layers ----------
  const LAYERS = [
    ['background', 'Background', 'The span background: one motion picture across the whole wall'],
    ['camera', 'Camera', 'A live camera in camera zones, or across the whole wall'],
    ['content', 'Content', 'The three zones: logos, titles, lyrics, videos, templates'],
    ['cover', 'Cover', 'Frames, edges, captions and an overlay picture'],
    ['announce', 'Announcements', 'A ticker or banner across the wall']
  ];

  // Layer presets: one click sets which layers are up and what each zone shows,
  // for each kind of moment in a service or event. Zones not named keep what they have.
  const on = (bg, cam, content, cover, ann) => ({ background: bg, camera: cam, content, cover, announce: ann });
  const LAYER_PRESETS = {
    'walk-in':      { label: 'Walk-in',         hint: 'Logos, title and announcements', layers: on(1, 0, 1, 1, 1), zones: { left: 'logo', center: 'title', right: 'logo' } },
    'worship':      { label: 'Worship',         hint: 'Lyrics over the span background', layers: on(1, 0, 1, 1, 0), zones: { left: 'span', center: 'lyrics', right: 'span' } },
    'worship-cam':  { label: 'Worship + camera', hint: 'Camera centre, lyrics on the sides', layers: on(1, 1, 1, 1, 0), zones: { left: 'lyrics', center: 'camera', right: 'lyrics' } },
    'sermon':       { label: 'Sermon',          hint: 'Camera centre, logos on the sides', layers: on(1, 1, 1, 1, 0), zones: { left: 'logo', center: 'camera', right: 'logo' } },
    'scripture':    { label: 'Scripture',       hint: 'The verse centre, camera on the sides', layers: on(1, 1, 1, 1, 0), zones: { left: 'camera', center: 'lyrics', right: 'camera' } },
    'announcements':{ label: 'Announcements',   hint: 'Title centre with the ticker', layers: on(1, 0, 1, 1, 1), zones: { left: 'logo', center: 'title', right: 'logo' } },
    'span':         { label: 'Span background', hint: 'One motion background everywhere', layers: on(1, 0, 1, 1, 0), zones: { left: 'span', center: 'span', right: 'span' } },
    'blackout':     { label: 'Blackout',        hint: 'Everything off', layers: on(0, 0, 0, 0, 0), zones: {} }
  };
  // what a preset of your own keeps
  function capturePreset(cfg, name) {
    const layers = {}, zones = {};
    for (const [k] of LAYERS) layers[k] = { on: !!cfg.layers[k].on, opacity: cfg.layers[k].opacity };
    for (const id of zoneIds(cfg)) zones[id] = cfg.zones[id].mode;
    return { label: name, layers, byId: zones, cameraSpan: !!cfg.camera.span };
  }
  function applyPreset(cfg, p) {
    if (!p) return cfg;
    for (const [k] of LAYERS) {
      const v = p.layers && p.layers[k];
      if (v == null) continue;
      if (typeof v === 'object') Object.assign(cfg.layers[k], { on: !!v.on }, v.opacity != null ? { opacity: v.opacity } : {});
      else cfg.layers[k].on = !!v;
    }
    if (p.byId) for (const [id, m] of Object.entries(p.byId)) setZoneMode(cfg, id, m);   // my presets: zone by zone
    else if (p.zones) applyByRole(cfg, p.zones);                                         // built-in: by role
    if (p.cameraSpan != null) cfg.camera.span = !!p.cameraSpan;
    return cfg;
  }

  // How hard the wall works. smooth: for laptops and older PCs.
  // scale: canvas pixels per wall pixel; fps: animation frames a second.
  const PERF = {
    quality: { output: { scale: 1, fps: 30 }, preview: { scale: 0.4, fps: 15 } },
    smooth:  { output: { scale: 0.5, fps: 20 }, preview: { scale: 0.25, fps: 8 } },
    lite:    { output: { scale: 0.35, fps: 15 }, preview: { scale: 0.2, fps: 5 } }   // no graphics card
  };
  // weak: '' (strong PC), 'smooth' (laptop, older PC) or 'lite' (no graphics card), from the app
  function perfMode(cfg, weak) {
    const m = cfg && cfg.output && cfg.output.perf;
    if (m === 'smooth' || m === 'quality' || m === 'lite') return m;
    return weak === 'lite' ? 'lite' : weak ? 'smooth' : 'quality';
  }

  global.LedZones = {
    PERF, perfMode,
    MODES, LAYOUTS, applyLayout, songSlides, lyricsFor, fromGaz,
    LAYERS, LAYER_PRESETS, capturePreset, applyPreset,
    WALLS, MAX_PARTS, columns, threeParts, newPartId, cleanParts, ensureZones, zoneIds, roles, setZoneMode, applyByRole,
    APP, SLOT, PRESET_SLOT, PALETTE, THEMES,
    defaultConfig, defaultZone, normalizeConfig, deepMerge, computeZones, toUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
