// GazPresenter link: finds GazPresenter on this PC or the network, follows its
// live words, and controls it.
//
// What GazPresenter offers (src/main/web-outputs.js and obs-link.js there):
//   GET  :5507/hello          who it is { app: "GazPresenter", id, name, port, led: { control, requireCode } }
//   GET  :5507/led/events     the live words as server-sent events ("lyrics")
//   POST :5507/led/action     { action, data, key }: next_slide, previous_slide,
//                             index_select_slide { index }, gaz_blank, clear_slide
//   POST :5507/led/pair       { code, name } -> { ok, key } when GazPresenter asks for its LED code
//   POST :5507/dock/api       { call, args, key }: library, song, show, save, bible …
//                             (this PC needs no key; another PC needs the panel key)
//   UDP 5511                  GazPresenter says "GAZOBS1 {t:'gaz', name}" every 3 s
//   UDP 5508                  "GAZOBS1 {t:'hello',…}" is answered with "{t:'here', port, dock}"
// The web port moves to 5509 when 5507 is taken, so both are tried.

const http = require("http")
const dgram = require("dgram")
const os = require("os")
const { EventEmitter } = require("events")

const PORTS = [5507, 5509]
const ANNOUNCE_PORT = 5511
const LINK_PORT = 5508
const PROTOCOL = "GAZOBS1"
const LED_ACTIONS = ["next_slide", "previous_slide", "index_select_slide", "gaz_blank", "clear_slide"]

const hostPart = (h) => (h.includes(":") && !h.startsWith("[") ? `[${h}]` : h)

function request(method, host, port, path, body, ms = 2500) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body))
    const req = http.request(
      { method, host: host.replace(/^\[|\]$/g, ""), port, path, timeout: ms, headers: data ? { "Content-Type": "application/json", "Content-Length": data.length } : {} },
      (res) => {
        const chunks = []
        res.on("data", (c) => chunks.push(c))
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8")
          let json = null
          try {
            json = JSON.parse(text)
          } catch {}
          resolve({ status: res.statusCode, json, text })
        })
      }
    )
    req.on("timeout", () => req.destroy(new Error("timeout")))
    req.on("error", reject)
    if (data) req.write(data)
    req.end()
  })
}

// this PC's own IPv4 networks: [{ address, net: "192.168.1" }]
function ownNetworks() {
  const out = []
  for (const n of Object.values(os.networkInterfaces()).flat()) {
    if (!n || n.family !== "IPv4" || n.internal || /^169\.254\./.test(n.address)) continue
    out.push({ address: n.address, net: n.address.split(".").slice(0, 3).join(".") })
  }
  return out
}
const isThisComputer = (h) => h === "127.0.0.1" || h === "localhost" || h === "::1" || ownNetworks().some((n) => n.address === h)

function broadcastAddresses() {
  const out = new Set(["255.255.255.255"])
  for (const n of Object.values(os.networkInterfaces()).flat()) {
    if (!n || n.family !== "IPv4" || n.internal || !n.netmask) continue
    const a = n.address.split(".").map(Number), m = n.netmask.split(".").map(Number)
    out.add(a.map((x, i) => (x | (~m[i] & 255)) & 255).join("."))
  }
  return [...out]
}

class GazLink extends EventEmitter {
  // memory: { host, port, id, name, key, dockKey } from last time; save(mem) keeps it
  constructor({ memory = {}, save = () => {}, name = os.hostname(), ports = PORTS, announcePort = ANNOUNCE_PORT, linkPort = LINK_PORT, scan = true } = {}) {
    super()
    this.mem = { ...memory }
    this.save = save
    this.appName = name
    this.ports = ports
    this.announcePort = announcePort
    this.linkPort = linkPort
    this.allowScan = scan
    this.state = "search" // search | connecting | live | lost | none
    this.note = ""
    this.host = ""
    this.port = 0
    this.info = null
    this.live = null
    this.needCode = false
    this.heard = new Map() // address -> time GazPresenter announced itself there
    this.es = null
    this.timers = new Set()
    this.scanning = false
    this.stopped = false
  }

  // ---------- state shown in the app ----------
  status() {
    return {
      state: this.state,
      note: this.note,
      host: this.host,
      port: this.port,
      name: this.mem.name || (this.info && this.info.name) || "",
      needCode: this.needCode,
      control: this.info && this.info.led ? this.info.led.control !== false : true,
      local: !!this.host && isThisComputer(this.host),
      live: this.live
    }
  }
  setState(state, note = this.note) {
    this.state = state
    this.note = note
    this.emit("status", this.status())
  }
  later(fn, ms) {
    const t = setTimeout(() => {
      this.timers.delete(t)
      if (!this.stopped) fn()
    }, ms)
    this.timers.add(t)
    return t
  }

  start() {
    this.stopped = false
    this.listen()
    this.find(false)
  }
  stop() {
    this.stopped = true
    for (const t of this.timers) clearTimeout(t)
    this.timers.clear()
    this.closeEvents()
    if (this.udp) {
      try {
        this.udp.close()
      } catch {}
      this.udp = null
    }
  }

  // ---------- finding GazPresenter ----------
  // GazPresenter says "I'm here" on UDP 5511: the fastest way to find it on the network
  listen() {
    if (this.udp || !this.announcePort) return
    const sock = dgram.createSocket({ type: "udp4", reuseAddr: true })
    sock.on("message", (buf, rinfo) => {
      const text = buf.toString("utf8")
      if (!text.startsWith(PROTOCOL + " ")) return
      let msg
      try {
        msg = JSON.parse(text.slice(PROTOCOL.length + 1))
      } catch {
        return
      }
      if (!msg || msg.t !== "gaz") return
      const first = !this.heard.has(rinfo.address)
      this.heard.set(rinfo.address, Date.now())
      if (first && (this.state === "none" || this.state === "search") && !this.host) this.find(false)
    })
    sock.on("error", () => {
      try {
        sock.close()
      } catch {}
      if (this.udp === sock) this.udp = null
    })
    sock.bind(this.announcePort, () => {})
    this.udp = sock
  }

  async hello(host, ms = 1500) {
    for (const port of this.ports) {
      try {
        const r = await request("GET", host, port, "/hello", null, ms)
        if (r.json && r.json.app === "GazPresenter") return { ...r.json, host, port: r.json.port || port }
      } catch {}
    }
    return null
  }

  async scan() {
    const nets = [...new Set(ownNetworks().map((n) => n.net))]
    if (this.mem.host && /^\d+\.\d+\.\d+\.\d+$/.test(this.mem.host)) nets.unshift(this.mem.host.split(".").slice(0, 3).join("."))
    for (const net of [...new Set(nets)]) {
      if (this.state === "live" || this.stopped) return null
      this.setState(this.state, `Looking on ${net}.x…`)
      const hosts = []
      for (let i = 1; i < 255; i++) hosts.push(`${net}.${i}`)
      const hits = []
      let at = 0
      await Promise.all(
        Array.from({ length: 48 }, async () => {
          while (at < hosts.length && !hits.length) {
            const h = hosts[at++]
            const r = await this.helloOne(h, 5507, 900)
            if (r) hits.push(r)
          }
        })
      )
      if (hits.length) return hits.find((g) => g.id && g.id === this.mem.id) || hits[0]
    }
    return null
  }
  async helloOne(host, port, ms) {
    try {
      const r = await request("GET", host, port, "/hello", null, ms)
      if (r.json && r.json.app === "GazPresenter") return { ...r.json, host, port: r.json.port || port }
    } catch {}
    return null
  }

  // remembered PC, this PC, PCs that announced themselves, then the local network
  async find(full) {
    if (this.scanning || this.stopped) return
    this.scanning = true
    if (this.state !== "lost") this.setState("search", "")
    try {
      let g = null
      if (this.mem.host) g = await this.hello(this.mem.host)
      if (!g) g = await this.hello("127.0.0.1", 800)
      if (!g) for (const h of this.heard.keys()) if ((g = await this.hello(h))) break
      if (!g && this.allowScan && this.state !== "lost") g = await this.scan(full)
      if (g) this.open(g)
      else if (this.state === "lost") this.later(() => this.find(false), 5000)
      else {
        this.setState("none", "")
        this.later(() => this.find(false), 30000)
      }
    } finally {
      this.scanning = false
    }
  }

  async connectTo(host) {
    host = String(host || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "")
    let port = null
    const m = /^(.*):(\d+)$/.exec(host)
    if (m && !host.includes("]") && m[1].split(":").length === 1) {
      host = m[1]
      port = +m[2]
    }
    if (!host) throw new Error("Type GazPresenter's address")
    const g = port ? await this.helloOne(host, port, 3000) : await this.hello(host, 3000)
    if (!g) throw new Error(`No GazPresenter answered at ${host}. Check that Web outputs is on in GazPresenter and both PCs are on the same network.`)
    this.open(g)
    return g
  }

  // ---------- following the live words ----------
  open(g) {
    this.closeEvents()
    this.host = g.host
    this.port = g.port
    this.info = g
    const same = this.mem.id && this.mem.id === g.id
    this.mem = { ...(same ? this.mem : {}), host: g.host, port: g.port, id: g.id, name: g.name }
    this.save(this.mem)
    this.needCode = !!(g.led && g.led.requireCode && !this.mem.key)
    this.setState("connecting", "")
    this.events()
  }

  events() {
    const req = http.get({ host: this.host, port: this.port, path: "/led/events", headers: { Accept: "text/event-stream" } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        return this.lost(req)
      }
      res.setEncoding("utf8")
      let buf = ""
      res.on("data", (chunk) => {
        buf += chunk.replace(/\r\n/g, "\n")
        let i
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i)
          buf = buf.slice(i + 2)
          let ev = "message"
          const data = []
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(6).trim()
            else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""))
          }
          if (ev === "lyrics" && data.length) {
            try {
              this.onLyrics(JSON.parse(data.join("\n")))
            } catch {}
          }
        }
      })
      res.on("end", () => this.lost(req))
      res.on("error", () => this.lost(req))
    })
    req.on("error", () => this.lost(req))
    req.setTimeout(0)
    this.es = req
  }
  closeEvents() {
    if (this.es) {
      const es = this.es
      this.es = null
      try {
        es.destroy()
      } catch {}
    }
  }

  onLyrics(d) {
    const c = d.current || {}
    this.live = {
      on: true,
      name: this.mem.name || "GazPresenter",
      title: d.title || "",
      text: c.text || "",
      reference: c.reference || "",
      blank: !!d.blank,
      index: typeof d.index === "number" ? d.index : -1,
      count: d.count || 0,
      next: d.next ? d.next.text || "" : "",
      previous: d.previous ? d.previous.text || "" : ""
    }
    clearTimeout(this.dropT)
    if (this.state !== "live") this.setState("live", "")
    this.emit("live", this.live)
    this.emit("status", this.status())
  }

  // a Wi-Fi blip keeps the last words on the wall; after a minute we let go
  lost(req) {
    if (!this.es || this.es !== req || this.stopped) return
    this.closeEvents()
    this.setState("lost", "")
    clearTimeout(this.dropT)
    this.dropT = this.later(() => this.drop(), 60000)
    this.later(() => this.find(false), 3000)
  }
  drop() {
    if (this.state === "lost") this.setState("none", "")
    if (this.live) {
      this.live = null
      this.emit("live", null)
    }
  }

  // ---------- controlling GazPresenter ----------
  ensure() {
    if (!this.host || this.state === "none" || this.state === "search") throw new Error("GazPresenter isn't connected")
  }

  // Next, Previous, Blank, Clear, go to a line: GazPresenter allows these from any PC
  async action(action, data = {}) {
    this.ensure()
    if (!LED_ACTIONS.includes(action)) throw new Error(`Unknown action ${action}`)
    const r = await request("POST", this.host, this.port, "/led/action", { action, data, key: this.mem.key || "" }).catch(() => null)
    if (!r) throw new Error("Couldn't reach GazPresenter")
    const j = r.json || {}
    if (j.needCode) {
      this.needCode = true
      this.emit("status", this.status())
      throw new Error("GazPresenter asks for its LED code (Settings → Web outputs)")
    }
    if (!j.ok) throw new Error(j.error || "GazPresenter said no")
    if (this.needCode) {
      this.needCode = false
      this.emit("status", this.status())
    }
    return j
  }

  async pair(code) {
    this.ensure()
    code = String(code || "").replace(/\D/g, "")
    const r = await request("POST", this.host, this.port, "/led/pair", { code, name: `GAZ LED Studio (${this.appName})` }).catch(() => null)
    if (!r) throw new Error("Couldn't reach GazPresenter")
    if (!r.json || !r.json.ok) throw new Error((r.json && r.json.error) || "That code isn't right")
    this.mem.key = r.json.key
    this.save(this.mem)
    this.needCode = false
    this.emit("status", this.status())
    return true
  }

  // The GazPresenter panel's calls: song list, a song's lines, show a song from a line,
  // a Bible verse. This PC needs no key; another PC gets the panel key by saying hello
  // the way the GazPresenter OBS plugin does.
  async dock(call, args = []) {
    this.ensure()
    const send = () => request("POST", this.host, this.port, "/dock/api", { call, args, key: this.mem.dockKey || "" }, 8000).catch(() => null)
    let r = await send()
    if (r && r.status === 403 && !isThisComputer(this.host)) {
      if (await this.fetchDockKey()) r = await send()
    }
    if (!r) throw new Error("Couldn't reach GazPresenter")
    if (r.status === 403) throw new Error("GazPresenter doesn't let this PC change songs. In GazPresenter turn on \"Let the OBS panel change songs\", or use this app on the GazPresenter PC.")
    if (r.status === 404) throw new Error("This GazPresenter is too old for song control. Update GazPresenter.")
    const j = r.json || {}
    if (!j.ok) throw new Error(j.error || "GazPresenter said no")
    return j.data
  }

  fetchDockKey(ms = 2500) {
    return new Promise((resolve) => {
      const sock = dgram.createSocket("udp4")
      const id = `gaz-led-studio-${os.hostname()}`.toLowerCase()
      const hello = `${PROTOCOL} ${JSON.stringify({ t: "hello", v: "1.0.0", id, name: `${os.hostname()} LED`.slice(0, 40) })}`
      let done = false
      const finish = (key) => {
        if (done) return
        done = true
        clearTimeout(t)
        try {
          sock.close()
        } catch {}
        if (key) {
          this.mem.dockKey = key
          this.save(this.mem)
        }
        resolve(!!key)
      }
      const t = setTimeout(() => finish(null), ms)
      sock.on("message", (buf) => {
        const text = buf.toString("utf8")
        if (!text.startsWith(PROTOCOL + " ")) return
        try {
          const m = JSON.parse(text.slice(PROTOCOL.length + 1))
          if (m && m.t === "here") finish(m.dock || null)
        } catch {}
      })
      sock.on("error", () => finish(null))
      sock.bind(0, () => {
        try {
          sock.setBroadcast(true)
        } catch {}
        sock.send(hello, this.linkPort, this.host.replace(/^\[|\]$/g, ""), () => {})
      })
    })
  }
}

module.exports = { GazLink, request, ownNetworks, broadcastAddresses, isThisComputer, LED_ACTIONS, PORTS, PROTOCOL }
