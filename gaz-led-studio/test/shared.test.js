const test = require("node:test")
const assert = require("node:assert")
require("../src/renderer/shared.js")
const LZ = globalThis.LedZones

test("settings from GAZ LED Display for OBS import", () => {
  const c = LZ.normalizeConfig({ sceneName: "LED Wall", obsItems: { left: 3 }, ndi: { outputName: "x" }, theme: { preset: "royal-gold" },
    zones: { left: { mode: "obs", obsSource: "Cam", lastMedia: "obs" }, center: { mode: "lyrics" }, right: { mode: "weird" } } })
  assert.equal(c.zones.left.mode, "camera")
  assert.equal(c.zones.left.lastMedia, "camera")
  assert.equal(c.zones.left.obsSource, undefined)
  assert.equal(c.zones.center.mode, "lyrics")
  assert.equal(c.zones.right.mode, "empty")
  assert.equal(c.sceneName, undefined)
  assert.equal(c.theme.preset, "royal-gold")
  assert.equal(c.layers.background.on, true)
  assert.equal(c.layers.announce.on, false)
})

test("layer presets set layers and zones; my own presets round-trip", () => {
  const c = LZ.defaultConfig()
  LZ.applyPreset(c, LZ.LAYER_PRESETS["worship-cam"])
  assert.equal(c.layers.camera.on, true)
  assert.deepEqual([c.zones.left.mode, c.zones.center.mode, c.zones.right.mode], ["lyrics", "camera", "lyrics"])
  LZ.applyPreset(c, LZ.LAYER_PRESETS.blackout)
  assert.ok(LZ.LAYERS.every(([k]) => !c.layers[k].on))
  assert.equal(c.zones.center.mode, "camera", "blackout leaves zones alone")
  c.layers.content.on = true; c.layers.content.opacity = 40; c.zones.left.mode = "span"
  const mine = LZ.capturePreset(c, "Mine")
  const d = LZ.defaultConfig()
  LZ.applyPreset(d, mine)
  assert.equal(d.layers.content.opacity, 40)
  assert.equal(d.layers.background.on, false)
  assert.equal(d.zones.left.mode, "span")
})

test("span layout makes every zone see-through", () => {
  const c = LZ.defaultConfig()
  LZ.applyLayout(c, "span-all")
  assert.deepEqual(["left", "center", "right"].map((k) => c.zones[k].mode), ["span", "span", "span"])
})

test("GazPresenter words go to lyric zones, split across the sides", () => {
  const c = LZ.defaultConfig()
  c.zones.left.mode = c.zones.right.mode = "lyrics"
  c.lyrics.sideMode = "split"
  c.lyrics.gaz = { on: true, text: "one\ntwo\nthree\nfour", reference: "", blank: false }
  assert.deepEqual(LZ.lyricsFor(c, "left"), ["one", "two"])
  assert.deepEqual(LZ.lyricsFor(c, "right"), ["three", "four"])
  c.lyrics.source = "local"
  assert.deepEqual(LZ.lyricsFor(c, "center"), ["Amazing grace, how sweet the sound", "That saved a wretch like me"])
})
