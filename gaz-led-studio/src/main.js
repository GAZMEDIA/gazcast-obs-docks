// GAZ LED Studio: the app. One control window, and the LED output window on
// the screen you choose. Settings are kept in settings.json in the app's data
// folder (%APPDATA%\GAZ LED Studio).

const { app, BrowserWindow, ipcMain, screen, dialog, powerSaveBlocker, Menu, shell, session, net } = require("electron")
const path = require("path")
const fs = require("fs")
const os = require("os")
const crypto = require("crypto")
const { GazLink } = require("./gazpresenter")
const L = require("./licence")
const { StudioRemote, newKey } = require("./remote")
require("./renderer/shared.js")
const LZ = globalThis.LedZones

const RENDERER = path.join(__dirname, "renderer")
const SETTINGS = () => path.join(app.getPath("userData"), "settings.json")

// a laptop or older PC: the wall draws less so the app stays smooth
const WEAK = os.cpus().length <= 4 || os.totalmem() < 8.5 * 1024 ** 3

// Some laptop graphics drivers freeze Electron apps. The graphics card can be
// turned off (Output tab), and is turned off by itself after it crashes twice.
let gpuNote = ""
try {
  const early = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "settings.json"), "utf8"))
  if (early && early.gpuOff) {
    app.disableHardwareAcceleration()
    if (early.gpuOff === "auto") gpuNote = "The graphics card stopped working twice, so GAZ LED Studio is drawing without it. You can turn it back on in Output."
  }
} catch {}
let gpuCrashes = 0
app.on("child-process-gone", (e, details) => {
  if (details.type !== "GPU" || details.reason === "clean-exit") return
  gpuCrashes++
  if (gpuCrashes >= 2 && !store.gpuOff) {
    store.gpuOff = "auto"
    saveStore(true)
  }
})

// ---------- settings ----------
let store = { config: null, looks: [], presets: [], gaz: {}, window: null, licence: {}, remote: {} }
function loadStore() {
  try {
    store = Object.assign(store, JSON.parse(fs.readFileSync(SETTINGS(), "utf8")))
  } catch {}
}
let saveT = null
function saveStore(now) {
  clearTimeout(saveT)
  const write = () => {
    try {
      fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true })
      const tmp = SETTINGS() + ".tmp"
      fs.writeFileSync(tmp, JSON.stringify(store, null, 1))
      fs.renameSync(tmp, SETTINGS())
    } catch (err) {
      console.error("Could not save settings", err)
    }
  }
  if (now) write()
  else saveT = setTimeout(write, 400)
}

// ---------- windows ----------
let control = null
let output = null
let outputInfo = null // { displayId, windowed }
let blocker = null

function createControl() {
  const b = store.window || {}
  control = new BrowserWindow({
    width: b.width || 1440,
    height: b.height || 900,
    x: b.x,
    y: b.y,
    minWidth: 980,
    minHeight: 620,
    title: "GAZ LED Studio",
    backgroundColor: "#14171a",
    icon: path.join(__dirname, "..", "build", "icon.ico"),
    // the preview rests while this window is minimised; only the LED output never does
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: true }
  })
  if (b.maximized) control.maximize()
  control.loadFile(path.join(RENDERER, "control.html"))
  const remember = () => {
    if (!control || control.isDestroyed()) return
    store.window = Object.assign(control.isMaximized() ? store.window || {} : control.getBounds(), { maximized: control.isMaximized() })
    saveStore()
  }
  control.on("resize", remember)
  control.on("move", remember)
  control.on("closed", () => {
    control = null
    closeOutput()
    app.quit()
  })
  // links open in the browser, never inside the app
  control.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: "deny" }
  })
}

function displays() {
  const primary = screen.getPrimaryDisplay().id
  const here = control ? screen.getDisplayMatching(control.getBounds()).id : primary
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    index: i + 1,
    label: d.label || `Screen ${i + 1}`,
    width: Math.round(d.bounds.width * d.scaleFactor),
    height: Math.round(d.bounds.height * d.scaleFactor),
    scale: d.scaleFactor,
    bounds: d.bounds,
    primary: d.id === primary,
    thisWindow: d.id === here
  }))
}

function openOutput({ displayId, windowed } = {}) {
  closeOutput()
  const all = screen.getAllDisplays()
  let note = ""
  if (all.length < 2 && !windowed) {
    windowed = true
    note = "Only one screen is connected, so the LED output opened in a window. Plug in the LED screen and press Send to LED screen again."
  }
  const d = all.find((x) => String(x.id) === String(displayId)) || all.find((x) => x.id !== screen.getPrimaryDisplay().id) || screen.getPrimaryDisplay()
  const b = d.bounds
  output = new BrowserWindow({
    x: windowed ? b.x + 60 : b.x,
    y: windowed ? b.y + 60 : b.y,
    width: windowed ? Math.min(1280, b.width - 120) : b.width,
    height: windowed ? Math.min(720, b.height - 120) : b.height,
    frame: !!windowed,
    show: false,
    title: "GAZ LED Studio · LED output",
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    skipTaskbar: !windowed,
    icon: path.join(__dirname, "..", "build", "icon.ico"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  })
  output.setMenu(null)
  output.loadFile(path.join(RENDERER, "wall.html"), { query: { output: "1" } })
  output.once("ready-to-show", () => {
    if (!output) return
    if (!windowed) {
      output.setBounds(b)
      output.setFullScreen(true)
      output.setAlwaysOnTop(true, "screen-saver")
    }
    output.showInactive()
    if (control) control.focus()
  })
  output.on("closed", () => {
    output = null
    outputInfo = null
    stopBlocker()
    sendControl("output:state", outputState())
  })
  // Esc on the output closes it (only when it has focus, so a click there first)
  output.webContents.on("before-input-event", (e, input) => {
    if (input.type === "keyDown" && input.key === "Escape") closeOutput()
  })
  outputInfo = { displayId: String(d.id), windowed: !!windowed, label: d.label || "", bounds: d.bounds }
  watchOutput(output, { displayId: String(d.id), windowed: !!windowed })
  if (!blocker) blocker = powerSaveBlocker.start("prevent-display-sleep")
  sendControl("output:state", outputState())
  return { ...outputState(), note }
}

// the LED output must keep going: a stuck page is reloaded, a crashed one opened again
function watchOutput(win, opts) {
  let stuck = null
  win.on("unresponsive", () => {
    clearTimeout(stuck)
    stuck = setTimeout(() => {
      if (output === win && !win.isDestroyed()) win.webContents.reload()
    }, 8000)
  })
  win.on("responsive", () => clearTimeout(stuck))
  win.webContents.on("render-process-gone", (e, details) => {
    if (output !== win || details.reason === "clean-exit") return
    setTimeout(() => {
      if (output === win) openOutput(opts)
    }, 1000)
  })
}
function closeOutput() {
  if (output && !output.isDestroyed()) output.destroy()
  output = null
  outputInfo = null
  stopBlocker()
  sendControl("output:state", outputState())
  return outputState()
}
function stopBlocker() {
  if (blocker != null && powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker)
  blocker = null
}
function outputState() {
  return { open: !!output, ...(outputInfo || {}) }
}

function sendControl(ch, data) {
  if (control && !control.isDestroyed()) control.webContents.send(ch, data)
}
function sendOutput(ch, data) {
  if (output && !output.isDestroyed()) output.webContents.send(ch, data)
}

// ---------- registration: free trial and plans ----------
// the same code however it was typed: B20271203-xxxxxxxx-xxxxxxxx-...
function cleanCode(code) {
  const c = String(code || "").replace(/[\s-]+/g, "")
  const m = /^([BSP]\d{8})(.+)$/.exec(c)
  return m ? m[1] + "-" + m[2].match(/.{1,8}/g).join("-") : c
}
function lic() {
  store.licence = store.licence || {}
  if (!store.licence.machine) store.licence.machine = crypto.randomUUID()
  return store.licence
}
function licState() {
  return L.licenceState(lic())
}
function can(feature) {
  return L.can(licState(), feature)
}
function sendLicence() {
  const st = licState()
  sendControl("licence", st)
  // GazPresenter's words only reach the wall on Standard and Pro
  if (!L.can(st, "gazLive")) sendOutput("gaz:live", null)
  if (!L.can(st, "output")) closeOutput()
  return st
}

// ask the website: the trial per email, newer codes, revoked codes
async function checkIn() {
  const l = lic()
  if (!L.validEmail(l.email)) return licState()
  const body = { machine: l.machine, email: l.email, name: l.name || "", church: l.church || "", code: l.code || "", version: app.getVersion(), computer: os.hostname() }
  const res = await net.fetch(L.CHECK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.ok) throw new Error(j.message || "The website did not answer (" + res.status + ").")
  l.server = { status: j.status, trialEnds: j.trialEnds || "", code: body.code, checkedAt: new Date().toISOString() }
  // a plan bought, given or extended on the website comes back as a code
  if (j.code && j.code !== l.code && L.codeInfo(l.email, j.code)) l.code = cleanCode(j.code)
  saveStore()
  return sendLicence()
}
let checkT = null
function checkLater(ms) {
  clearTimeout(checkT)
  checkT = setTimeout(() => {
    checkIn().catch(() => {}).finally(() => checkLater(24 * 3600 * 1000))
  }, ms)
}

// ---------- GazPresenter ----------
const gaz = new GazLink({
  memory: {},
  save: (mem) => {
    store.gaz = mem
    saveStore()
  }
})
gaz.on("status", (s) => sendControl("gaz:status", s))
gaz.on("live", (live) => {
  if (!can("gazLive")) return
  sendControl("gaz:live", live)
  sendOutput("gaz:live", live)
})

// ---------- messages from the windows ----------
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...args) => {
    try {
      return { ok: true, data: await (ch === "state:get" ? fn(e) : fn(...args)) }
    } catch (err) {
      return { ok: false, error: err.message || String(err) }
    }
  })
}

handle("gpu:set", (on) => {
  store.gpuOff = on ? false : "user"
  saveStore(true)
  return true
})
// '' strong PC, 'smooth' laptop or older PC, 'lite' no graphics card (or it is turned off)
function machineLevel() {
  let soft = !!store.gpuOff
  try {
    const f = app.getGPUFeatureStatus()
    soft = soft || /software|unavailable|disabled/.test(String(f.gpu_compositing || "")) || /software|unavailable|disabled/.test(String(f["2d_canvas"] || ""))
  } catch {}
  return soft ? "lite" : WEAK ? "smooth" : ""
}
handle("state:get", (e) => ({ weak: machineLevel(), gpu: !store.gpuOff, gpuNote, config: output && e && e.sender === output.webContents ? forPlan(store.config) : store.config, looks: store.looks, presets: store.presets, gaz: can("gazLive") ? gaz.live : null, gazStatus: gaz.status(), output: outputState(), displays: displays(), version: app.getVersion(), licence: licState() }))
handle("config:set", (config) => {
  store.config = config
  saveStore()
  sendOutput("config", forPlan(config))
  return true
})
// Basic: no camera or announcements layer on the wall
function forPlan(config) {
  if (!config || can("layers")) return config
  const c = JSON.parse(JSON.stringify(config))
  for (const k of ["camera", "announce"]) if (c.layers && c.layers[k]) c.layers[k].on = false
  return c
}
handle("looks:set", (looks) => {
  store.looks = Array.isArray(looks) ? looks : []
  saveStore()
  return true
})
handle("presets:set", (presets) => {
  store.presets = Array.isArray(presets) ? presets : []
  saveStore()
  return true
})
handle("displays:list", () => displays())
handle("output:open", (opts) => {
  if (!can("output")) throw new Error("Your free trial has ended. Register GAZ LED Studio to go live on the LED wall.")
  return openOutput(opts)
})
handle("output:close", () => closeOutput())
handle("output:identify", () => {
  // a big number on every screen for three seconds
  for (const d of displays()) {
    const w = new BrowserWindow({ x: d.bounds.x + 40, y: d.bounds.y + 40, width: 260, height: 200, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, show: false })
    w.loadURL("data:text/html," + encodeURIComponent(`<body style="margin:0;font:700 150px Segoe UI,sans-serif;color:#19ff9c;text-shadow:0 0 20px #000,0 0 4px #000;display:flex;align-items:center;justify-content:center;height:100vh;overflow:hidden">${d.index}</body>`))
    w.once("ready-to-show", () => w.showInactive())
    setTimeout(() => !w.isDestroyed() && w.destroy(), 3000)
  }
  return true
})
handle("file:pick", async (kind) => {
  const filters = {
    image: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"] }],
    video: [{ name: "Videos", extensions: ["mp4", "webm", "mov", "m4v", "mkv", "ogv"] }],
    json: [{ name: "Settings", extensions: ["json"] }]
  }[kind] || []
  const r = await dialog.showOpenDialog(control, { properties: ["openFile"], filters })
  return r.canceled ? "" : r.filePaths[0]
})
handle("gaz:find", () => gaz.find(true))
handle("gaz:connect", (host) => gaz.connectTo(host).then((g) => ({ name: g.name, host: g.host })))
handle("gaz:pair", (code) => gaz.pair(code))
handle("gaz:action", (name, data) => {
  if (!can("gazLive")) throw new Error("GazPresenter's words and Prev, Next and Blank come with the Standard and Pro plans.")
  return gaz.action(name, data)
})
handle("gaz:dock", (call, args) => {
  if (!can("gazControl")) throw new Error("Songs, hymns and Bible verses from GazPresenter come with the Pro plan.")
  return gaz.dock(call, args)
})
handle("licence:get", () => licState())
// start the free trial: name, email and church
handle("licence:register", async (d) => {
  d = d || {}
  if (!String(d.name || "").trim()) throw new Error("Please type your name.")
  if (!L.validEmail(d.email)) throw new Error("Please type a real email address.")
  const l = lic()
  const email = L.normaliseEmail(d.email)
  if (email !== l.email) {
    l.code = ""
    l.server = null
  }
  Object.assign(l, { email, name: String(d.name).trim().slice(0, 200), church: String(d.church || "").trim().slice(0, 200) })
  if (!l.trialStart) l.trialStart = L.localToday()
  saveStore(true)
  await checkIn().catch(() => {})
  return sendLicence()
})
// a code bought on the website or given by Gaz Media
handle("licence:unlock", async (code) => {
  const l = lic()
  const clean = cleanCode(code)
  const info = L.codeInfo(l.email, clean)
  if (!info) throw new Error("That code is not for " + (l.email || "this email") + ". Check that you typed the email you bought it with.")
  l.code = clean
  saveStore(true)
  await checkIn().catch(() => {})
  return sendLicence()
})
handle("licence:check", () => checkIn())
handle("licence:buy", () => shell.openExternal(L.BUY_URL))
handle("gaz:status", () => gaz.status())

// ---------- GazPresenter runs the wall (its console and Engineer remote) ----------
let lastPreset = ""
function remoteKey() {
  if (!store.remote || typeof store.remote !== "object") store.remote = {}
  if (!store.remote.key) {
    store.remote.key = newKey()
    saveStore()
  }
  return store.remote.key
}
function allPresets() {
  return Object.entries(LZ.LAYER_PRESETS)
    .map(([id, p]) => ({ id, label: p.label, hint: p.hint || "", p }))
    .concat((store.presets || []).map((p, i) => ({ id: "my-" + i, label: p.label || "Preset " + (i + 1), hint: "My preset", p })))
}
function wallState() {
  const cfg = LZ.normalizeConfig(store.config || null)
  const roles = LZ.roles(cfg)
  return {
    app: "GAZ LED Studio",
    version: app.getVersion(),
    name: os.hostname(),
    plan: licState().tier || "none",
    canRun: can("layers"),
    output: outputState().open,
    preset: lastPreset,
    presets: allPresets().map(({ id, label, hint }) => ({ id, label, hint })),
    layouts: Object.entries(LZ.LAYOUTS).map(([id, l]) => ({ id, label: l.label })),
    layers: LZ.LAYERS.map(([id, label]) => ({ id, label, on: !!cfg.layers[id].on, opacity: cfg.layers[id].opacity })),
    zones: LZ.zoneIds(cfg).map((id) => ({ id, name: (cfg.partitions.find((p) => p.id === id) || {}).name || id, role: roles[id] || "", mode: cfg.zones[id].mode })),
    modes: Object.entries(LZ.MODES).map(([id, label]) => ({ id, label }))
  }
}
function applyRemote(cfg, preset) {
  store.config = cfg
  lastPreset = preset
  saveStore()
  sendOutput("config", forPlan(cfg))
  sendControl("remote:config", { config: cfg, preset })
}
async function remoteCommand(cmd, args) {
  if (cmd === "state") return wallState()
  if (!can("layers")) throw new Error("Running the LED wall from GazPresenter comes with the Standard and Pro plans of GAZ LED Studio.")
  const cfg = LZ.normalizeConfig(JSON.parse(JSON.stringify(store.config || null)))
  if (cmd === "preset") {
    const p = allPresets().find((x) => x.id === String(args[0]))
    if (!p) throw new Error("No such preset")
    LZ.applyPreset(cfg, p.p)
    applyRemote(cfg, p.id)
  } else if (cmd === "layout") {
    if (!LZ.LAYOUTS[args[0]]) throw new Error("No such layout")
    LZ.applyLayout(cfg, args[0])
    applyRemote(cfg, "")
  } else if (cmd === "layer") {
    const l = cfg.layers[String(args[0])]
    if (!l) throw new Error("No such layer")
    const v = args[1] || {}
    if ("on" in v) l.on = !!v.on
    if (typeof v.opacity === "number" && isFinite(v.opacity)) l.opacity = Math.max(0, Math.min(1, v.opacity))
    applyRemote(cfg, "")
  } else if (cmd === "zone") {
    const id = String(args[0])
    if (!cfg.zones[id] || !LZ.MODES[args[1]]) throw new Error("No such zone or mode")
    LZ.setZoneMode(cfg, id, args[1])
    applyRemote(cfg, "")
  } else if (cmd === "output") {
    if (args[0]) {
      if (!output) {
        if (!can("output")) throw new Error("Register GAZ LED Studio to go live on the LED wall.")
        const o = cfg.output || {}
        openOutput({ displayId: o.display || "", windowed: !!o.windowed })
      }
    } else closeOutput()
  } else throw new Error("Unknown command")
  return wallState()
}
const studioRemote = new StudioRemote({
  run: remoteCommand,
  key: remoteKey,
  version: app.getVersion(),
  targets: () => [gaz.host, ...[...gaz.heard].filter(([, at]) => Date.now() - at < 20000).map(([a]) => a)]
})
// a newer GazPresenter answers our hello with its panel key too: keep it for songs and Bible
studioRemote.on("found", (g) => {
  const addr = String(g.address || "").replace(/^::ffff:/, "")
  if (g.dock && gaz.host && (addr === gaz.host || gaz.status().local) && gaz.mem.dockKey !== g.dock) {
    gaz.mem.dockKey = g.dock
    gaz.save(gaz.mem)
  }
})

// ---------- start ----------
app.setAppUserModelId("ng.com.gazgoc.ledstudio")
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on("second-instance", () => {
    if (control) {
      if (control.isMinimized()) control.restore()
      control.focus()
    }
  })
  app.whenReady().then(() => {
    loadStore()
    gaz.mem = Object.assign({}, store.gaz || {})
    Menu.setApplicationMenu(null)
    // cameras: only this app's own pages ask, so allow them
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(permission === "media" || permission === "fullscreen"))
    session.defaultSession.setPermissionCheckHandler((wc, permission) => permission === "media" || permission === "fullscreen")
    createControl()
    gaz.start()
    studioRemote.start().catch(() => {})
    checkLater(5000)
    const changed = () => sendControl("displays", displays())
    screen.on("display-added", changed)
    screen.on("display-removed", (e, d) => {
      changed()
      // the LED screen was unplugged: close the output so it doesn't land on the main screen
      if (outputInfo && String(d.id) === outputInfo.displayId) closeOutput()
    })
    screen.on("display-metrics-changed", changed)
  })
  app.on("before-quit", () => {
    gaz.stop()
    studioRemote.stop()
    saveStore(true)
  })
  app.on("window-all-closed", () => app.quit())
}
