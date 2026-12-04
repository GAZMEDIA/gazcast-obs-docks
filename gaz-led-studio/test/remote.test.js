const test = require("node:test")
const assert = require("node:assert")
const http = require("http")
const dgram = require("dgram")
const { StudioRemote, sameKey } = require("../src/remote")

function post(port, body) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = http.request({ method: "POST", host: "127.0.0.1", port, path: "/api", headers: { "Content-Type": "application/json", "Content-Length": data.length } }, (res) => {
      const c = []
      res.on("data", (x) => c.push(x))
      res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(c).toString()) }))
    })
    req.on("error", reject)
    req.end(data)
  })
}

test("sameKey", () => {
  assert.ok(sameKey("abc", "abc"))
  assert.ok(!sameKey("abc", "abd"))
  assert.ok(!sameKey("", ""))
  assert.ok(!sameKey("ab", "abc"))
})

test("GazPresenter finds the wall and runs it with the key", async () => {
  // a pretend GazPresenter listening for hellos
  const gp = dgram.createSocket("udp4")
  const hellos = []
  await new Promise((r) => gp.bind(0, "127.0.0.1", r))
  gp.on("message", (buf, rinfo) => {
    hellos.push(JSON.parse(buf.toString().slice(8)))
    gp.send(`GAZOBS1 ${JSON.stringify({ t: "here", name: "CHURCH-PC", dock: "dk" })}`, rinfo.port, rinfo.address)
  })
  const calls = []
  const r = new StudioRemote({ run: async (cmd, args) => (calls.push([cmd, args]), cmd === "boom" ? Promise.reject(new Error("no")) : { cmd }), key: () => "secret-key", version: "9", ports: [5612, 5613], linkPort: gp.address().port })
  const found = new Promise((res) => r.once("found", res))
  const port = await r.start()
  assert.equal(port, 5612)
  const f = await found
  assert.equal(f.dock, "dk")
  assert.equal(hellos[0].t, "led")
  assert.equal(hellos[0].port, 5612)
  assert.equal(hellos[0].key, "secret-key")
  assert.equal(r.seen()[0].name, "CHURCH-PC")

  assert.equal((await post(port, { cmd: "state", key: "wrong" })).status, 403)
  const ok = await post(port, { cmd: "preset", args: ["worship"], key: "secret-key" })
  assert.deepEqual(ok.json, { ok: true, data: { cmd: "preset" } })
  assert.deepEqual(calls[0], ["preset", ["worship"]])
  const bad = await post(port, { cmd: "boom", key: "secret-key" })
  assert.deepEqual(bad.json, { ok: false, error: "no" })

  // a second app on the same PC takes the next port
  const r2 = new StudioRemote({ run: async () => 1, key: () => "k", ports: [5612, 5613], linkPort: gp.address().port })
  assert.equal(await r2.start(), 5613)
  await r2.stop()
  await r.stop()
  gp.close()
})
