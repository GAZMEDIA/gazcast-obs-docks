// The bridge between the app's pages and the app (main.js).
const { contextBridge, ipcRenderer } = require("electron")

const call = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args)
  if (!r || !r.ok) throw new Error((r && r.error) || "Failed")
  return r.data
}
const on = (ch) => (cb) => {
  const fn = (e, data) => cb(data)
  ipcRenderer.on(ch, fn)
  return () => ipcRenderer.removeListener(ch, fn)
}

contextBridge.exposeInMainWorld("gazApp", {
  getState: () => call("state:get"),
  setConfig: (config) => call("config:set", config),
  setLooks: (looks) => call("looks:set", looks),
  setPresets: (presets) => call("presets:set", presets),
  displays: () => call("displays:list"),
  openOutput: (opts) => call("output:open", opts),
  closeOutput: () => call("output:close"),
  identify: () => call("output:identify"),
  pickFile: (kind) => call("file:pick", kind),
  setGpu: (on) => call("gpu:set", on),
  gaz: {
    find: () => call("gaz:find"),
    connect: (host) => call("gaz:connect", host),
    pair: (code) => call("gaz:pair", code),
    action: (name, data) => call("gaz:action", name, data),
    dock: (name, args) => call("gaz:dock", name, args || []),
    status: () => call("gaz:status")
  },
  licence: {
    get: () => call("licence:get"),
    register: (d) => call("licence:register", d),
    unlock: (code) => call("licence:unlock", code),
    check: () => call("licence:check"),
    buy: () => call("licence:buy")
  },
  onLicence: on("licence"),
  onConfig: on("config"),
  onGaz: on("gaz:live"),
  onGazStatus: on("gaz:status"),
  onOutput: on("output:state"),
  onDisplays: on("displays"),
  onRemote: on("remote:config")
})
