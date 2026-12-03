// A stand-in GazPresenter for tests and for trying the app without it:
// /hello, /led/events, /led/action, /led/pair and /dock/api, like GazPresenter's web outputs.
//   node test/mock-gazpresenter.js [port]
const http = require("http")

const SONGS = [
  { id: "s1", title: "Amazing Grace", author: "John Newton", slides: ["Amazing grace, how sweet the sound\nThat saved a wretch like me", "I once was lost, but now am found\nWas blind but now I see", "'Twas grace that taught my heart to fear\nAnd grace my fears relieved"] },
  { id: "s2", title: "Way Maker", author: "Sinach", slides: ["You are here, moving in our midst\nI worship You, I worship You", "Way maker, miracle worker\nPromise keeper, light in the darkness", "My God, that is who You are"] }
]

function createMock({ port = 0, requireCode = false, code = "123456", name = "MOCK-GAZ" } = {}) {
  const state = { song: SONGS[0], index: 0, blank: false, cleared: false, actions: [], dock: [] }
  const clients = new Set()
  const live = () => {
    const sl = state.cleared ? [] : state.song.slides
    const w = (t) => (t == null ? null : { text: t, reference: "", label: "" })
    return { title: state.cleared ? "" : state.song.title, index: state.cleared ? -1 : state.index, count: sl.length, blank: state.blank, current: w(sl[state.index]), next: w(sl[state.index + 1]), previous: state.index > 0 ? w(sl[state.index - 1]) : null }
  }
  const pushLive = () => { const j = JSON.stringify(live()); for (const r of clients) r.write(`event: lyrics\ndata: ${j}\n\n`) }
  const json = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }); res.end(JSON.stringify(obj)) }
  const body = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { r(JSON.parse(b || "{}")) } catch { r({}) } }) })
  const KEY = "paired-key"

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x")
    if (url.pathname === "/hello") return json(res, 200, { app: "GazPresenter", id: "mock-1", name, port: server.address().port, led: { control: true, requireCode } })
    if (url.pathname === "/led/live") return json(res, 200, live())
    if (url.pathname === "/led/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" })
      res.write(`event: lyrics\ndata: ${JSON.stringify(live())}\n\n`)
      clients.add(res)
      req.on("close", () => clients.delete(res))
      return
    }
    if (url.pathname === "/led/pair" && req.method === "POST") {
      const b = await body(req)
      return b.code === code ? json(res, 200, { ok: true, key: KEY }) : json(res, 200, { ok: false, error: "That code isn't right" })
    }
    if (url.pathname === "/led/action" && req.method === "POST") {
      const b = await body(req)
      if (requireCode && b.key !== KEY) return json(res, 401, { ok: false, error: "Enter the LED code shown in GazPresenter", needCode: true })
      state.actions.push(b.action)
      const n = state.song.slides.length
      if (b.action === "next_slide") { state.cleared = false; state.blank = false; state.index = Math.min(n - 1, state.index + 1) }
      else if (b.action === "previous_slide") state.index = Math.max(0, state.index - 1)
      else if (b.action === "index_select_slide") { state.cleared = false; state.index = Math.max(0, Math.min(n - 1, +(b.data || {}).index || 0)) }
      else if (b.action === "gaz_blank") state.blank = (b.data && b.data.value != null) ? !!b.data.value : !state.blank
      else if (b.action === "clear_slide") state.cleared = true
      else return json(res, 403, { ok: false, error: "LED Zones can only move through the slides and blank" })
      pushLive()
      return json(res, 200, { ok: true })
    }
    if (url.pathname === "/dock/api" && req.method === "POST") {
      const b = await body(req)
      state.dock.push(b.call)
      const args = b.args || []
      if (b.call === "library") return json(res, 200, { ok: true, data: { songs: SONGS.map(({ id, title, author }) => ({ id, title, author })), hymns: [{ id: "hymn-1", title: "1. Holy, Holy, Holy" }] } })
      if (b.call === "song") { const s = SONGS.find((x) => x.id === args[0]); return s ? json(res, 200, { ok: true, data: { id: s.id, title: s.title, author: s.author, slides: s.slides.map((t) => ({ text: t })) } }) : json(res, 200, { ok: false, error: "That song isn't in GazPresenter any more" }) }
      if (b.call === "show") { const s = SONGS.find((x) => x.id === args[0]); state.song = s; state.index = +args[1] || 0; state.cleared = false; state.blank = false; pushLive(); return json(res, 200, { ok: true, data: true }) }
      if (b.call === "bible") { state.song = { id: "bible", title: String(args[0]), slides: ["For God so loved the world, that he gave his only begotten Son"] }; state.index = 0; state.cleared = false; pushLive(); return json(res, 200, { ok: true, data: true }) }
      return json(res, 200, { ok: false, error: `Unknown call ${b.call}` })
    }
    json(res, 404, { ok: false, error: "Not found" })
  })
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, state, port: server.address().port, close: () => { for (const r of clients) r.end(); const p = new Promise((r) => server.close(r)); server.closeAllConnections(); return p } })))
}

module.exports = { createMock, SONGS }
if (require.main === module) createMock({ port: +process.argv[2] || 5507 }).then((m) => console.log(`Mock GazPresenter on http://127.0.0.1:${m.port}`))
