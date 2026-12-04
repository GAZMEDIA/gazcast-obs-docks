const test = require("node:test")
const assert = require("node:assert")
const { GazLink } = require("../src/gazpresenter")
const { createMock } = require("./mock-gazpresenter")

const wait = (fn, ms = 3000) => new Promise((resolve, reject) => {
  const t0 = Date.now()
  const tick = () => { let v; try { v = fn() } catch {} if (v) return resolve(v); if (Date.now() - t0 > ms) return reject(new Error("timed out")); setTimeout(tick, 20) }
  tick()
})

function link(mock, extra = {}) {
  const saved = []
  const g = new GazLink({ ports: [mock.port], announcePort: 0, scan: false, save: (m) => saved.push({ ...m }), ...extra })
  return { g, saved }
}

test("finds GazPresenter on this PC and follows its words", async () => {
  const mock = await createMock()
  const { g, saved } = link(mock)
  g.start()
  await wait(() => g.state === "live")
  assert.equal(g.live.title, "Amazing Grace")
  assert.match(g.live.text, /Amazing grace/)
  assert.equal(g.live.index, 0)
  assert.equal(g.live.count, 3)
  assert.equal(saved.at(-1).name, "MOCK-GAZ")
  assert.equal(g.status().local, true)
  g.stop(); await mock.close()
})

test("Next, Previous, line, Blank and Clear control GazPresenter", async () => {
  const mock = await createMock()
  const { g } = link(mock)
  g.start()
  await wait(() => g.state === "live")
  await g.action("next_slide")
  await wait(() => g.live.index === 1)
  await g.action("previous_slide")
  await wait(() => g.live.index === 0)
  await g.action("index_select_slide", { index: 2 })
  await wait(() => g.live.index === 2 && /grace that taught/.test(g.live.text))
  await g.action("gaz_blank")
  await wait(() => g.live.blank === true)
  await g.action("clear_slide")
  await wait(() => g.live.index === -1)
  assert.deepEqual(mock.state.actions, ["next_slide", "previous_slide", "index_select_slide", "gaz_blank", "clear_slide"])
  await assert.rejects(g.action("delete_everything"), /Unknown action/)
  g.stop(); await mock.close()
})

test("songs, show a song from a line, and a Bible verse", async () => {
  const mock = await createMock()
  const { g } = link(mock)
  g.start()
  await wait(() => g.state === "live")
  const lib = await g.dock("library")
  assert.equal(lib.songs.length, 2)
  const song = await g.dock("song", ["s2"])
  assert.equal(song.slides.length, 3)
  await g.dock("show", ["s2", 1])
  await wait(() => g.live.title === "Way Maker" && g.live.index === 1)
  await g.dock("bible", ["John 3:16"])
  await wait(() => g.live.title === "John 3:16")
  await assert.rejects(g.dock("song", ["nope"]), /isn't in GazPresenter/)
  g.stop(); await mock.close()
})

test("asks for the LED code, then pairs and remembers the key", async () => {
  const mock = await createMock({ requireCode: true })
  const { g, saved } = link(mock)
  g.start()
  await wait(() => g.state === "live")
  assert.equal(g.status().needCode, true)
  await assert.rejects(g.action("next_slide"), /LED code/)
  await assert.rejects(g.pair("000000"), /isn't right/)
  await g.pair("123 456")
  assert.equal(saved.at(-1).key, "paired-key")
  await g.action("next_slide")
  await wait(() => g.live.index === 1)
  assert.equal(g.status().needCode, false)
  g.stop(); await mock.close()
})

test("keeps the last words when GazPresenter drops, and reconnects", async () => {
  const mock = await createMock()
  const { g } = link(mock)
  g.start()
  await wait(() => g.state === "live")
  const port = mock.port
  await mock.close()
  await wait(() => g.state === "lost" || g.state === "search")
  assert.ok(g.live, "last words stay up")
  const again = await createMock({ port })
  await wait(() => g.state === "live", 9000)
  g.stop(); await again.close()
})

test("typed address connects; a wrong one says what to check", async () => {
  const mock = await createMock()
  const { g } = link(mock, { ports: [1] })
  await g.connectTo(`127.0.0.1:${mock.port}`)
  await wait(() => g.state === "live")
  await assert.rejects(g.connectTo("127.0.0.1:1"), /Web outputs/)
  g.stop(); await mock.close()
})
