// GAZ LED Studio registration: the 7-day free trial and the yearly plans.
//
// A plan is bought on gazgoc.com.ng (or given by Gaz Media) and comes as a
// code: the plan's letter (B Basic, S Standard, P Pro), its last day and a
// signature of "gaz-led-studio-plan-v1|email|LETTER|YYYYMMDD" made with Gaz
// Media's private key. Checking it needs only the public key below (the same
// one GazPresenter uses), so a code works with no internet, for one email only.
//
// The app also checks in with the website when it opens and once a day
// (POST /wp-json/gazpresenter/v1/led-studio/check). The website keeps the
// trial per email, sends a newer code when a plan was bought, given or
// extended, and can revoke a code.

const crypto = require("crypto")

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAqrwZe7sLa8E0I0wQEA4df+Zy46Qu2lAxutvBL6v7Mdo=
-----END PUBLIC KEY-----`

const CHECK_URL = "https://gazgoc.com.ng/wp-json/gazpresenter/v1/led-studio/check"
const BUY_URL = "https://gazgoc.com.ng/gaz-led-studio/#prices"
const TRIAL_DAYS = 7

const TIERS = {
  B: { id: "basic", name: "Basic" },
  S: { id: "standard", name: "Standard" },
  P: { id: "pro", name: "Pro" }
}
const RANK = { none: 0, basic: 1, standard: 2, pro: 3 }

// What each plan can do. The trial can do everything.
const FEATURES = {
  output: "basic", // the LED output itself
  layers: "standard", // camera and announcements layers, layer presets
  gazLive: "standard", // GazPresenter's live words, Prev, Next, Blank
  gazControl: "pro" // GazPresenter's songs, hymns and Bible
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
function fromBase58(text) {
  let n = 0n
  for (const ch of text) {
    const i = ALPHABET.indexOf(ch)
    if (i < 0) return Buffer.alloc(0)
    n = n * 58n + BigInt(i)
  }
  let hex = n.toString(16)
  if (hex.length % 2) hex = "0" + hex
  const lead = text.match(/^1*/)[0].length
  return Buffer.concat([Buffer.alloc(lead), n > 0n ? Buffer.from(hex, "hex") : Buffer.alloc(0)])
}
function toBase58(bytes) {
  let n = BigInt("0x" + (Buffer.from(bytes).toString("hex") || "0"))
  let out = ""
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = "1" + out
  }
  return out
}

const normaliseEmail = (e) => String(e || "").trim().toLowerCase()
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normaliseEmail(e))

function payload(email, letter, ymd) {
  return Buffer.from(`gaz-led-studio-plan-v1|${normaliseEmail(email)}|${letter}|${ymd}`, "utf8")
}
function ymdDay(ymd) {
  const d = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
  const t = new Date(d + "T00:00:00Z")
  return !isNaN(t) && t.toISOString().slice(0, 10) === d ? d : ""
}

// What a code gives this email: { tier, name, ends }, or null
function codeInfo(email, code, publicKeyPem = PUBLIC_KEY) {
  if (!validEmail(email) || !code) return null
  const m = /^([BSP])(\d{8})(.+)$/.exec(String(code).replace(/[\s-]+/g, ""))
  if (!m || !ymdDay(m[2])) return null
  const sig = fromBase58(m[3])
  if (sig.length !== 64) return null
  try {
    if (!crypto.verify(null, payload(email, m[1], m[2]), crypto.createPublicKey(publicKeyPem), sig)) return null
  } catch {
    return null
  }
  return { tier: TIERS[m[1]].id, name: TIERS[m[1]].name, ends: ymdDay(m[2]) }
}

// for tests and for Gaz Media's own tools
function makeCode(email, tier, endDay, privateKeyPem) {
  const letter = Object.keys(TIERS).find((k) => TIERS[k].id === tier || k === tier)
  const ymd = String(endDay).replace(/-/g, "")
  if (!letter || !ymdDay(ymd) || !validEmail(email)) throw new Error("Bad email, plan or day")
  const sig = crypto.sign(null, payload(email, letter, ymd), crypto.createPrivateKey(privateKeyPem))
  return letter + ymd + "-" + toBase58(sig).match(/.{1,8}/g).join("-")
}

function addDays(day, n) {
  const t = new Date(day + "T12:00:00Z")
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 86400000)

// The licence now, from what is saved:
// lic = { email, name, church, code, trialStart, server: { status, trialEnds, checkedAt } }
// -> { registered, status: none|trial|trial_over|active|ending|ended|revoked, tier, plan, ends, trialEnds, daysLeft, email }
function licenceState(lic, today = localToday(), publicKeyPem = PUBLIC_KEY) {
  lic = lic || {}
  const out = { registered: validEmail(lic.email), email: lic.email || "", name: lic.name || "", church: lic.church || "", status: "none", tier: "none", plan: "", ends: "", trialEnds: "", daysLeft: 0, buyUrl: BUY_URL }
  if (!out.registered) return out
  const server = lic.server || {}
  // the trial: the website's day wins (it keeps one trial per email); else the day this PC started
  const trialEnds = server.trialEnds || (lic.trialStart ? addDays(lic.trialStart, TRIAL_DAYS - 1) : addDays(today, TRIAL_DAYS - 1))
  out.trialEnds = trialEnds
  const info = codeInfo(lic.email, lic.code, publicKeyPem)
  const revoked = server.status === "revoked" && server.code === lic.code
  if (info && !revoked) {
    out.plan = info.name
    out.ends = info.ends
    if (info.ends >= today) {
      out.daysLeft = daysBetween(today, info.ends) + 1
      out.status = out.daysLeft <= 7 ? "ending" : "active"
      out.tier = info.tier
      return out
    }
    out.status = "ended"
  }
  if (revoked) out.status = "revoked"
  if (trialEnds >= today) {
    out.status = out.status === "none" ? "trial" : out.status
    if (out.status === "trial") {
      out.tier = "pro"
      out.daysLeft = daysBetween(today, trialEnds) + 1
    }
    return out
  }
  if (out.status === "none") out.status = "trial_over"
  return out
}

function can(state, feature) {
  return RANK[(state && state.tier) || "none"] >= RANK[FEATURES[feature] || "pro"]
}

module.exports = { PUBLIC_KEY, CHECK_URL, BUY_URL, TRIAL_DAYS, TIERS, FEATURES, codeInfo, makeCode, licenceState, can, validEmail, normaliseEmail, localToday, addDays }
