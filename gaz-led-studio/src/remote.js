// GazPresenter's own remote: lets GazPresenter (its console, and its Engineer
// remote through it) run this LED wall, so one person runs the words and the
// wall from one place.
//
// How GazPresenter finds us, the same way it finds OBS:
//   UDP 5508  we say  "GAZOBS1 {t:'led', v, id, name, port, key}"  every 3 s, only to
//             GazPresenter PCs we know (this PC, the one we're connected to, and
//             any that announced themselves on UDP 5511), never to the whole network
//             because the message carries our key
//   HTTP <port> (5512, or the next free one up to 5515)
//     GET  /hello  { app: "GAZ LED Studio", id, name, version }
//     POST /api    { cmd, args, key } -> { ok, data } | { ok: false, error }
// The key is made once and kept in settings; a call without it gets 403.

const http = require("http")
const dgram = require("dgram")
const os = require("os")
const crypto = require("crypto")
const { EventEmitter } = require("events")

const PORTS = [5512, 5513, 5514, 5515]
const LINK_PORT = 5508
const PROTOCOL = "GAZOBS1"
const EVERY = 3000
const HEARD_FOR = 20000

const newKey = () => crypto.randomBytes(18).toString("base64url")

// both strings, same length, compared in constant time
function sameKey(a, b) {
  const x = Buffer.from(String(a || ""))
  const y = Buffer.from(String(b || ""))
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y)
}

function readBody(req, max = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (c) => {
      size += c.length
      if (size > max) {
        reject(new Error("Too big"))
        req.destroy()
      } else chunks.push(c)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

class StudioRemote extends EventEmitter {
  // run(cmd, args): does a command, returns its answer (may throw)
  // key(): our key; targets(): GazPresenter hosts to say hello to
  constructor({ run, key, targets = () => [], name = () => os.hostname(), version = "", ports = PORTS, linkPort = LINK_PORT }) {
    super()
    this.run = run
    this.key = key
    this.targets = targets
    this.name = name
    this.version = version
    this.ports = ports
    this.linkPort = linkPort
    this.port = 0
    this.server = null
    this.udp = null
    this.timer = null
    this.id = `led-${os.hostname()}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 40)
    this.gazSeen = new Map() // address -> { name, at } GazPresenters that answered our hello
  }

  async start() {
    if (this.server) return this.port
    for (const port of this.ports) {
      const ok = await this.listenOn(port)
      if (ok) break
    }
    if (!this.server) return 0
    const sock = dgram.createSocket("udp4")
    sock.on("message", (buf, rinfo) => this.onReply(buf.toString("utf8"), rinfo))
    sock.on("error", () => {})
    this.udp = sock
    sock.bind(0, () => {
      if (this.udp === sock) this.hello()
    })
    this.timer = setInterval(() => this.hello(), EVERY)
    this.timer.unref?.()
    return this.port
  }

  listenOn(port) {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this.onRequest(req, res))
      server.once("error", () => resolve(false))
      server.listen(port, "0.0.0.0", () => {
        this.server = server
        this.port = port
        resolve(true)
      })
    })
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
    try {
      this.udp && this.udp.close()
    } catch {}
    this.udp = null
    const s = this.server
    this.server = null
    if (!s) return Promise.resolve()
    s.closeAllConnections?.()
    return new Promise((resolve) => s.close(() => resolve()))
  }

  hello() {
    if (!this.udp || !this.port) return
    try {
      this.udp.address()
    } catch {
      return // not bound yet
    }
    const text = `${PROTOCOL} ${JSON.stringify({ t: "led", v: this.version, id: this.id, name: String(this.name() || "LED wall").slice(0, 40), port: this.port, key: this.key() })}`
    const hosts = new Set(["127.0.0.1", ...this.targets().filter(Boolean).map((h) => String(h).replace(/^\[|\]$/g, "").replace(/^::ffff:/, ""))])
    for (const h of hosts) {
      if (h.includes(":")) continue // the UDP socket is IPv4
      try {
        this.udp.send(text, this.linkPort, h, () => {})
      } catch {}
    }
  }

  onReply(text, rinfo) {
    if (!text.startsWith(PROTOCOL + " ")) return
    try {
      const m = JSON.parse(text.slice(PROTOCOL.length + 1))
      if (!m || m.t !== "here") return
      const first = !this.gazSeen.has(rinfo.address)
      this.gazSeen.set(rinfo.address, { name: String(m.name || "GazPresenter").slice(0, 40), at: Date.now(), dock: m.dock || "" })
      if (first) this.emit("found", { address: rinfo.address, name: m.name, dock: m.dock || "" })
    } catch {}
  }

  // GazPresenters that heard us lately
  seen() {
    const now = Date.now()
    return [...this.gazSeen].filter(([, v]) => now - v.at < HEARD_FOR).map(([address, v]) => ({ address, name: v.name }))
  }

  async onRequest(req, res) {
    const send = (status, body) => {
      const data = Buffer.from(JSON.stringify(body))
      res.writeHead(status, { "Content-Type": "application/json", "Content-Length": data.length, "Cache-Control": "no-store" })
      res.end(data)
    }
    try {
      const url = new URL(req.url, "http://x")
      if (req.method === "GET" && url.pathname === "/hello") return send(200, { app: "GAZ LED Studio", id: this.id, name: this.name(), version: this.version })
      if (req.method === "POST" && url.pathname === "/api") {
        let body
        try {
          body = JSON.parse((await readBody(req)) || "{}")
        } catch {
          return send(400, { ok: false, error: "Bad request" })
        }
        if (!sameKey(body.key, this.key())) return send(403, { ok: false, error: "Wrong key" })
        try {
          const data = await this.run(String(body.cmd || ""), Array.isArray(body.args) ? body.args : [])
          return send(200, { ok: true, data })
        } catch (err) {
          return send(200, { ok: false, error: err.message || String(err) })
        }
      }
      send(404, { ok: false, error: "Not found" })
    } catch {
      try {
        send(500, { ok: false, error: "Failed" })
      } catch {}
    }
  }
}

module.exports = { StudioRemote, newKey, sameKey, PORTS, LINK_PORT, PROTOCOL }
