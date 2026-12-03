// The free trial, plan codes and what each plan unlocks.
const test = require("node:test")
const assert = require("node:assert")
const crypto = require("crypto")
const L = require("../src/licence")

const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519")
const PRIV = privateKey.export({ type: "pkcs8", format: "pem" })
const PUB = publicKey.export({ type: "spki", format: "pem" })
const email = "Pastor@Church.org"

test("a code works for its email only, with its plan and last day", () => {
  const code = L.makeCode(email, "standard", "2027-12-03", PRIV)
  assert.match(code, /^S20271203-/)
  assert.deepStrictEqual(L.codeInfo("pastor@church.org", code, PUB), { tier: "standard", name: "Standard", ends: "2027-12-03" })
  assert.deepStrictEqual(L.codeInfo(email, code.replace(/-/g, " "), PUB).tier, "standard")
  assert.strictEqual(L.codeInfo("other@church.org", code, PUB), null)
  assert.strictEqual(L.codeInfo(email, code.replace("S2027", "P2027"), PUB), null)
  assert.strictEqual(L.codeInfo(email, code, L.PUBLIC_KEY), null)
})

test("the trial gives everything for 7 days, then nothing", () => {
  const lic = { email, trialStart: "2026-12-01" }
  let st = L.licenceState(lic, "2026-12-01", PUB)
  assert.strictEqual(st.status, "trial")
  assert.strictEqual(st.daysLeft, 7)
  assert.ok(L.can(st, "gazControl"))
  st = L.licenceState(lic, "2026-12-07", PUB)
  assert.strictEqual(st.status, "trial")
  assert.strictEqual(st.daysLeft, 1)
  st = L.licenceState(lic, "2026-12-08", PUB)
  assert.strictEqual(st.status, "trial_over")
  assert.ok(!L.can(st, "output"))
})

test("the website's trial day wins (one trial per email)", () => {
  const st = L.licenceState({ email, trialStart: "2026-12-10", server: { trialEnds: "2026-12-07" } }, "2026-12-10", PUB)
  assert.strictEqual(st.status, "trial_over")
})

test("each plan unlocks its own features", () => {
  const at = (tier) => L.licenceState({ email, trialStart: "2026-01-01", code: L.makeCode(email, tier, "2027-12-03", PRIV) }, "2026-12-03", PUB)
  const basic = at("basic"), standard = at("standard"), pro = at("pro")
  assert.strictEqual(basic.status, "active")
  assert.deepStrictEqual(["output", "layers", "gazLive", "gazControl"].map((f) => L.can(basic, f)), [true, false, false, false])
  assert.deepStrictEqual(["output", "layers", "gazLive", "gazControl"].map((f) => L.can(standard, f)), [true, true, true, false])
  assert.deepStrictEqual(["output", "layers", "gazLive", "gazControl"].map((f) => L.can(pro, f)), [true, true, true, true])
})

test("ending soon, ended and revoked", () => {
  const code = L.makeCode(email, "pro", "2026-12-08", PRIV)
  const lic = { email, trialStart: "2026-01-01", code }
  assert.strictEqual(L.licenceState(lic, "2026-12-03", PUB).status, "ending")
  const ended = L.licenceState(lic, "2026-12-09", PUB)
  assert.strictEqual(ended.status, "ended")
  assert.ok(!L.can(ended, "output"))
  const revoked = L.licenceState(Object.assign({}, lic, { server: { status: "revoked", code } }), "2026-12-03", PUB)
  assert.strictEqual(revoked.status, "revoked")
  assert.ok(!L.can(revoked, "output"))
  // a new code after a revoke works again
  const fresh = L.makeCode(email, "pro", "2027-12-03", PRIV)
  assert.strictEqual(L.licenceState(Object.assign({}, lic, { code: fresh, server: { status: "revoked", code } }), "2026-12-03", PUB).status, "active")
})

test("not registered yet", () => {
  const st = L.licenceState({}, "2026-12-03", PUB)
  assert.strictEqual(st.registered, false)
  assert.ok(!L.can(st, "output"))
})
