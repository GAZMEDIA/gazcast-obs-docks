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
      output: { display: '', scale: 'fit', windowed: false },   // scale: fit (fill the screen) | pixel (1:1 at X/Y)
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

  // Settings from GAZ LED Display for OBS (or an older version) become this app's settings
  function normalizeConfig(cfg) {
    const c = deepMerge(defaultConfig(), cfg || {});
    for (const k of ['left', 'center', 'right']) {
      const z = c.zones[k];
      if (!MODES[z.mode]) z.mode = z.mode === 'obs' ? 'camera' : 'empty';
      if (z.lastMedia === 'obs') z.lastMedia = 'camera';
      delete z.obsSource;
    }
    delete c.obsItems; delete c.sceneName; delete c.ndi;
    return c;
  }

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
    const sides = ['left', 'right'].filter((k) => cfg.zones[k].mode === 'lyrics');
    if (L.sideMode === 'split' && zoneKey !== 'center' && sides.length === 2) {
      const half = Math.ceil(slide.length / 2);
      return zoneKey === 'left' ? slide.slice(0, half) : slide.slice(half);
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
    'video-all':       { label: 'Video on all three',          set: { left: 'media', center: 'media', right: 'media' } },
    'logos-lyrics':    { label: 'Logos + lyrics centre',       set: { left: 'logo', center: 'lyrics', right: 'logo' } },
    'templates':       { label: 'Animated templates only',     set: { left: 'template', center: 'template', right: 'template' } },
    'span-all':        { label: 'Span background on all three', set: { left: 'span', center: 'span', right: 'span' } },
    'span-lyrics':     { label: 'Span background + lyrics centre', set: { left: 'span', center: 'lyrics', right: 'span' } },
    'camera-lyrics':   { label: 'Camera centre + lyrics sides', set: { left: 'lyrics', center: 'camera', right: 'lyrics' } },
    'camera-logos':    { label: 'Camera centre + logos',        set: { left: 'logo', center: 'camera', right: 'logo' } }
  };
  function applyLayout(cfg, id) {
    const L = LAYOUTS[id]; if (!L) return cfg;
    for (const k of Object.keys(L.set)) { const z = cfg.zones[k]; z.mode = L.set[k] === 'media' ? media(z) : L.set[k]; }
    return cfg;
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
    'span':         { label: 'Span background', hint: 'One motion background across all three', layers: on(1, 0, 1, 1, 0), zones: { left: 'span', center: 'span', right: 'span' } },
    'blackout':     { label: 'Blackout',        hint: 'Everything off', layers: on(0, 0, 0, 0, 0), zones: {} }
  };
  // what a preset of your own keeps
  function capturePreset(cfg, name) {
    const layers = {}, zones = {};
    for (const [k] of LAYERS) layers[k] = { on: !!cfg.layers[k].on, opacity: cfg.layers[k].opacity };
    for (const k of ['left', 'center', 'right']) zones[k] = cfg.zones[k].mode;
    return { label: name, layers, zones, cameraSpan: !!cfg.camera.span };
  }
  function applyPreset(cfg, p) {
    if (!p) return cfg;
    for (const [k] of LAYERS) {
      const v = p.layers && p.layers[k];
      if (v == null) continue;
      if (typeof v === 'object') Object.assign(cfg.layers[k], { on: !!v.on }, v.opacity != null ? { opacity: v.opacity } : {});
      else cfg.layers[k].on = !!v;
    }
    for (const [k, m] of Object.entries(p.zones || {})) if (MODES[m] && cfg.zones[k]) {
      cfg.zones[k].mode = m;
      if (m === 'video' || m === 'camera' || m === 'template' || m === 'span') cfg.zones[k].lastMedia = m;
    }
    if (p.cameraSpan != null) cfg.camera.span = !!p.cameraSpan;
    return cfg;
  }

  global.LedZones = {
    MODES, LAYOUTS, applyLayout, songSlides, lyricsFor, fromGaz,
    LAYERS, LAYER_PRESETS, capturePreset, applyPreset,
    APP, SLOT, PRESET_SLOT, PALETTE, THEMES,
    defaultConfig, defaultZone, normalizeConfig, deepMerge, computeZones, toUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
