// GAZ LED Studio: the app. One control window, and the LED output window on
// the screen you choose. Settings are kept in settings.json in the app's data
// folder (%APPDATA%\GAZ LED Studio).

const { app, BrowserWindow, ipcMain, screen, dialog, powerSaveBlocker, Menu, shell, session } = require("electron")
const path = require("path")
const fs = require("fs")
const { GazLink } = require("./gazpresenter")

const RENDERER = path.join(__dirname, "renderer")
const SETTINGS = () => path.join(app.getPath("userData"), "settings.json")

// ---------- settings ----------
let store = { config: null, looks: [], presets: [], gaz: {}, window: null }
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
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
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
  if (!blocker) blocker = powerSaveBlocker.start("prevent-display-sleep")
  sendControl("output:state", outputState())
  return outputState()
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
  sendControl("gaz:live", live)
  sendOutput("gaz:live", live)
})

// ---------- messages from the windows ----------
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (err) {
      return { ok: false, error: err.message || String(err) }
    }
  })
}

handle("state:get", () => ({ config: store.config, looks: store.looks, presets: store.presets, gaz: gaz.live, gazStatus: gaz.status(), output: outputState(), displays: displays(), version: app.getVersion() }))
handle("config:set", (config) => {
  store.config = config
  saveStore()
  sendOutput("config", config)
  return true
})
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
handle("output:open", (opts) => openOutput(opts))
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
handle("gaz:action", (name, data) => gaz.action(name, data))
handle("gaz:dock", (call, args) => gaz.dock(call, args))
handle("gaz:status", () => gaz.status())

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
    saveStore(true)
  })
  app.on("window-all-closed", () => app.quit())
}
