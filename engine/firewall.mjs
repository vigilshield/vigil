// Vigil firewall: every send is replayed on a fork of the chain head (eth_simulateV1), its asset moves and approvals
// are read, its outflow is counted against the owner's rules, and it gets a verdict: allow, review (held) or block.
// Ways in, all with the same key and rules:  REST /api/v1/*   ·   RPC proxy /api/rpc/<key>   ·   MCP /api/mcp
// The owner manages keys, rules, held sends and the log from /app (sign-in with an Ethereum signature).
// Vigil never holds or asks for a private key: agents sign locally and hand over signed bytes.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { rpc, headHex as cachedHead, route, send, readBody, limited, codeKind, tokenMeta, fmtUnits, bornInfo, scanApprovals, statEvent, withPrio, capSet, onExit, CHAIN_ID } from "./server.mjs";
import { decodeSignedTx, recoverPersonal } from "./crypto.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(process.env.DATA_DIR || path.join(HERE, "data"));
const DB_FILE = path.join(DATA, "firewall.json");
const ETH = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"; // eth_simulateV1 traceTransfers reports native moves from this address
const ZERO = "0x0000000000000000000000000000000000000000";
const T_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const T_APPROVAL_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const T_1155_SINGLE = "0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62";
const T_1155_BATCH = "0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb";
const WEI = 10n ** 18n, DAY = 86_400_000, MAX_HELD = 100;
const lc = (a) => (a || "").toLowerCase();
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a || "");
const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
const hx = (n) => "0x" + n.toString(16);
const eth = (wei) => fmtUnits(wei < 0n ? -wei : wei, 18);
const toWei = (s) => { s = String(s ?? "0").trim(); if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("bad ETH amount: " + s); const [i, f = ""] = s.split("."); return BigInt(i) * WEI + BigInt((f + "0".repeat(18)).slice(0, 18)); };
const rid = (n = 9) => crypto.randomBytes(n).toString("base64url");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/* ---------------- store ---------------- */
export const DEFAULT_RULES = { maxPerTxEth: "1", dailyCapEth: "2.5", blockUnlimited: true, holdNewContractsHours: 24, allowlistOnly: false, allowlist: [] };
// an unreadable file is moved aside, never silently replaced by an empty store on the next save
function loadDb() {
  let raw;
  try { raw = fs.readFileSync(DB_FILE, "utf8"); } catch (e) { if (e.code === "ENOENT") return {}; console.error("firewall.json unreadable:", e.message); process.exit(1); }
  try { const d = JSON.parse(raw); if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("not an object"); return d; }
  catch (e) {
    const bad = `${DB_FILE}.corrupt-${Date.now()}`;
    try { fs.renameSync(DB_FILE, bad); } catch (e2) { console.error(`firewall.json is corrupt (${e.message}) and could not be moved aside (${e2.message}); refusing to start`); process.exit(1); }
    console.error(`firewall.json is corrupt (${e.message}); moved it to ${bad} and started with an empty store`);
    return {};
  }
}
export const db = loadDb();
db.users ||= {}; db.sessions ||= {};
const keyIndex = new Map();
for (const [owner, u] of Object.entries(db.users)) {
  u.keys ||= []; u.activity ||= []; u.held ||= [];
  // the spend ledger replaces counting from the (capped) activity log; seed it once from the log
  u.spend ||= u.activity.filter((a) => a.at > Date.now() - DAY && (a.status === "sent" || a.status === "released") && BigInt(a.outWei || "0") > 0n).map((a) => ({ id: a.id, at: a.at, wei: a.outWei }));
  for (const k of u.keys) keyIndex.set(k.hash, { owner, id: k.id });
}
// throttled, not debounced: a write lands at most 300 ms after the first change, however busy the server is
let saveT = null;
function writeNow() {
  if (saveT) { clearTimeout(saveT); saveT = null; }
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(DB_FILE + ".tmp", JSON.stringify(db)); fs.renameSync(DB_FILE + ".tmp", DB_FILE); } catch (e) { console.error("firewall save failed", e.message); }
}
function save() { if (!saveT) saveT = setTimeout(writeNow, 300); }
export function flush() { if (saveT) writeNow(); }
onExit(flush);
function user(owner) {
  owner = lc(owner);
  return (db.users[owner] ||= { rules: { ...DEFAULT_RULES }, keys: [], activity: [], held: [], spend: [] });
}
function authKey(key) {
  if (!/^vgl_[A-Za-z0-9_-]{20,64}$/.test(key || "")) return null;
  const hit = keyIndex.get(sha(key)); if (!hit) return null;
  const u = db.users[hit.owner], k = u && u.keys.find((x) => x.id === hit.id);
  if (!k) return null;
  k.last = Date.now(); // written with the next real change; not worth a save of its own
  return { owner: hit.owner, u, key: k };
}
const bearer = (req) => (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();

/* ---------------- spend ledger ----------------
   Every ETH outflow that may have left the wallet, pruned by time only. The daily cap reads this, never the
   activity log (which keeps the last 500 entries of any kind and could be flushed out with checks). */
export function spent24h(u) {
  const since = Date.now() - DAY;
  u.spend = (u.spend || []).filter((x) => x.at > since);
  let s = 0n; for (const x of u.spend) s += BigInt(x.wei || "0");
  return s;
}
export function reserve(u, id, wei) { if (BigInt(wei || "0") > 0n) { (u.spend ||= []).push({ id, at: Date.now(), wei: String(wei) }); save(); } }
export function unreserve(u, id) { const n = (u.spend || []).length; u.spend = (u.spend || []).filter((x) => x.id !== id); if (u.spend.length !== n) save(); }

// one owner's sends run one at a time, so two sends can never both see the same "spent so far"
const chains = new Map();
export function serial(key, fn) {
  const p = (chains.get(key) || Promise.resolve()).then(() => fn());
  const tail = p.then(() => {}, () => {});
  chains.set(key, tail);
  tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
  return p;
}

// broadcast once. "already known" means this very tx is in the pool: that is a send. An error with no JSON-RPC code
// (timeout, dropped connection) may still have reached the node, so the caller keeps the outflow on the ledger.
export async function broadcast(raw, hash) {
  try { const h = await rpc("eth_sendRawTransaction", [raw]); return { ok: true, hash: h || hash }; }
  catch (e) {
    const msg = e.message || "broadcast failed";
    if (/already known|known transaction|already imported|already exists/i.test(msg)) return { ok: true, hash };
    return { ok: false, error: msg, maybeSent: e.code == null && !/too many requests|rate limit/i.test(msg) };
  }
}

/* ---------------- chain helpers (cached) ---------------- */
// "wallet" | "delegated" (EIP-7702) | "contract", or "unknown" when the read failed (not cached: it is retried next time)
const kindCache = new Map();
async function kind(a) {
  const h = kindCache.get(a); if (h && Date.now() - h.t < 600_000) return h.v;
  try { const v = await codeKind(a); capSet(kindCache, a, { v, t: Date.now() }, 20_000); return v; } catch { return "unknown"; }
}
const isWallet = (k) => k === "wallet" || k === "delegated";
// birth timestamp per contract (seconds); the age is worked out against now, so it keeps growing. null = unknown.
const ageCache = new Map();
// Age in hours, Infinity when the contract is older than the state the RPC keeps (then it is not "young" by any
// hold window this RPC can check), null when the read failed (the caller holds the send).
async function ageHours(addr, head) {
  let ts = ageCache.get(addr);
  if (ts == null) {
    try {
      const b = await bornInfo(addr, head);
      if (b.min) return Infinity;
      const bb = await rpc("eth_getBlockByNumber", [hx(BigInt(b.block)), false]);
      ts = parseInt(bb.timestamp, 16); if (!Number.isFinite(ts)) return null;
      capSet(ageCache, addr, ts, 20_000);
    } catch { return null; }
  }
  return Math.max(0, (Date.now() / 1000 - ts) / 3600);
}
const fmtAge = (h) => (h < 1 ? Math.max(1, Math.round(h * 60)) + " min" : h < 48 ? Math.round(h) + " h" : Math.round(h / 24) + " days");
const word = (data, i) => { const w = data.slice(2 + i * 64, 2 + (i + 1) * 64); return w.length === 64 ? BigInt("0x" + w) : 0n; };

/* ---------------- the check ---------------- */
// tx: { from, to, value (wei bigint), data, and for a signed send gas + fee fields }
//   →  { verdict, risk, reasons, diff, approvals, outWei, simulated }
export async function analyze(tx, u) {
  const R = u.rules || DEFAULT_RULES, from = lc(tx.from), to = tx.to ? lc(tx.to) : null;
  const allow = new Set((R.allowlist || []).map(lc)), listed = (a) => allow.has(lc(a));
  const reasons = [], add = (level, pts, text) => reasons.push({ level, pts, text });
  const headHex = await cachedHead(), head = parseInt(headHex, 16);
  const call = { from, value: hx(tx.value), data: tx.data || "0x" };
  if (to) call.to = to;
  // a signed send is replayed with its own gas limit and fees, so a contract that branches on gasleft() or
  // tx.gasprice sees on the fork what it will see on chain; if the node will not take those fields, the plain call runs
  const full = { ...call };
  if (tx.gas != null) full.gas = hx(tx.gas);
  if (tx.maxFeePerGas != null) { full.maxFeePerGas = hx(tx.maxFeePerGas); full.maxPriorityFeePerGas = hx(tx.maxPriorityFeePerGas || 0n); }
  else if (tx.gasPrice != null) full.gasPrice = hx(tx.gasPrice);
  const feeCap = tx.gas != null ? tx.gas * (tx.maxFeePerGas ?? tx.gasPrice ?? 0n) : 0n;
  // simulate as if the wallet could pay, so the verdict shows what the send would do; a shortfall is its own reason
  let bal = 0n; try { bal = BigInt(await rpc("eth_getBalance", [from, headHex])); } catch {}
  if (bal < tx.value) add("review", 15, `The wallet holds ${eth(bal)} ETH; this send needs ${eth(tx.value)} ETH plus gas.`);
  const need = tx.value + feeCap + WEI;
  const over = bal < need ? { [from]: { balance: hx(need) } } : undefined;
  const simulate = async (c) => (await rpc("eth_simulateV1", [{ blockStateCalls: [{ calls: [c], ...(over ? { stateOverrides: over } : {}) }], traceTransfers: true, validation: false }, headHex]))[0].calls[0];
  let sim;
  for (const c of Object.keys(full).length > Object.keys(call).length ? [full, call] : [call]) {
    try { sim = await simulate(c); break; } catch (e) { sim = { status: "0x0", error: { message: e.message }, logs: [] }; }
  }
  const ok = sim.status === "0x1";
  if (!ok) add("block", 60, `Reverts on the fork${sim.error?.message ? ": " + String(sim.error.message).slice(0, 120) : ""}. It would fail on chain and burn gas.`);

  // asset moves for `from`
  const flows = new Map(); // asset -> { in, out, nftIn, nftOut, outTo }
  const flow = (a) => (flows.has(a) || flows.set(a, { in: 0n, out: 0n, nftIn: 0, nftOut: 0, outTo: new Set() }), flows.get(a));
  const moved = (asset, a, b, v, nft) => {
    const n = nft ? Number(v > 1_000_000n ? 1_000_000n : v) : 0;
    if (a === from) { const f = flow(asset); if (nft) f.nftOut += n; else f.out += v; f.outTo.add(b); }
    if (b === from) { const f = flow(asset); if (nft) f.nftIn += n; else f.in += v; }
  };
  const approvals = [];
  const logs = sim.logs || [];
  for (const l of logs) {
    try {
      const tp = (l.topics || []).map(lc), t0 = tp[0], asset = lc(l.address), data = l.data && l.data !== "0x" ? l.data : "0x";
      const at = (i) => "0x" + tp[i].slice(26);
      if (t0 === T_TRANSFER && tp.length >= 3) {
        const nft = tp.length === 4;
        moved(asset, at(1), at(2), nft ? 1n : word(data, 0), nft);
      } else if (t0 === T_1155_SINGLE && tp.length === 4) {
        moved(asset, at(2), at(3), word(data, 1), true);
      } else if (t0 === T_1155_BATCH && tp.length === 4) {
        const off = Number(word(data, 1) / 32n), len = Number(word(data, off));
        let sum = 0n; for (let i = 1; i <= Math.min(len, 1000); i++) sum += word(data, off + i);
        moved(asset, at(2), at(3), sum, true);
      } else if (t0 === T_APPROVAL && tp.length >= 3 && at(1) === from) {
        const nft = tp.length === 4, v = nft ? 1n : word(data, 0);
        if (v > 0n) approvals.push({ token: asset, spender: at(2), value: v, all: false, nft });
      } else if (t0 === T_APPROVAL_ALL && tp.length >= 3 && at(1) === from) {
        if (word(data, 0) !== 0n) approvals.push({ token: asset, spender: at(2), value: 0n, all: true, nft: true });
      }
    } catch {}
  }

  const diff = [], meta = new Map();
  let outWei = flows.get(ETH)?.out || 0n;
  for (const [asset, f] of flows) {
    const m = asset === ETH ? { symbol: "ETH", decimals: 18 } : await tokenMeta(asset).catch(() => ({ symbol: "?", decimals: 18 }));
    meta.set(asset, m);
    if (f.out) diff.push({ dir: "out", asset, symbol: m.symbol, amount: fmtUnits(f.out, m.decimals) });
    if (f.in) diff.push({ dir: "in", asset, symbol: m.symbol, amount: fmtUnits(f.in, m.decimals) });
    if (f.nftOut) diff.push({ dir: "out", asset, symbol: m.symbol, amount: f.nftOut + " NFT" });
    if (f.nftIn) diff.push({ dir: "in", asset, symbol: m.symbol, amount: f.nftIn + " NFT" });
  }
  const anyOut = [...flows.values()].some((f) => f.out || f.nftOut), anyIn = [...flows.values()].some((f) => f.in || f.nftIn);

  // approvals given by this send
  const apOut = [];
  for (const a of approvals) {
    const sk = await kind(a.spender), m = await tokenMeta(a.token).catch(() => ({ symbol: "?", decimals: 18 }));
    const unlimited = a.all || (!a.nft && a.value >= 1n << 128n);
    apOut.push({ token: a.token, symbol: m.symbol, spender: a.spender, spenderKind: sk === "delegated" ? "wallet" : sk, amount: a.all ? "all items" : unlimited ? "unlimited" : a.nft ? "1 NFT" : fmtUnits(a.value, m.decimals) });
    const allowed = listed(a.spender);
    if (isWallet(sk)) add("block", 55, `Approves ${a.all ? "all your " + m.symbol + " items" : (unlimited ? "unlimited " : "") + m.symbol} to a plain wallet (${short(a.spender)}). That is how drainers work.`);
    else if (sk === "unknown") add("review", 25, `Could not verify what the spender ${short(a.spender)} is (chain read failed), so this approval is held.`);
    else if (unlimited && R.blockUnlimited && !allowed) add("block", 45, `Unlimited ${m.symbol} approval to ${short(a.spender)}. Your rules block unlimited approvals.`);
    else if (unlimited && !allowed) add("review", 25, `Unlimited ${m.symbol} approval to ${short(a.spender)}.`);
    else if (!allowed && !a.nft) {
      // a capped approval that covers the whole balance is as good as an unlimited one
      let tb = null;
      try { const r = await rpc("eth_call", [{ to: a.token, data: "0x70a08231" + from.slice(2).padStart(64, "0") }, headHex]); tb = r && r !== "0x" ? BigInt(r.slice(0, 66)) : 0n; } catch {}
      if (tb == null) add("review", 20, `Could not read your ${m.symbol} balance to size the approval to ${short(a.spender)}.`);
      else if (a.value >= tb) add("review", 25, `Approves ${fmtUnits(a.value, m.decimals)} ${m.symbol} to ${short(a.spender)}: that covers your whole ${m.symbol} balance.`);
    }
    if (sk === "contract" && !allowed && R.holdNewContractsHours > 0) {
      const age = await ageHours(a.spender, head);
      if (age == null) add("review", 20, `Could not verify when the spender ${short(a.spender)} was deployed (chain read failed).`);
      else if (age < R.holdNewContractsHours) add("review", 20, `The spender ${short(a.spender)} was deployed ${fmtAge(age)} ago (your rule holds anything under ${R.holdNewContractsHours} h).`);
    }
  }

  // where the assets go
  const toKind = to ? await kind(to) : "contract";
  if (to && toKind === "unknown") add("review", 20, `Could not verify what ${short(to)} is (chain read failed), so the send is held.`);
  // a call into code: a contract, an EIP-7702 delegated account, or the wallet calling itself
  const viaContract = !!to && (toKind === "contract" || toKind === "delegated" || to === from);
  const t0 = logs[0]?.topics?.[0] && lc(logs[0].topics[0]);
  const directTransfer = viaContract && logs.length === 1 && flows.has(to) && !flows.get(to).in && (t0 === T_TRANSFER || t0 === T_1155_SINGLE); // plain token.transfer()
  const recipient = directTransfer ? "0x" + lc(logs[0].topics[t0 === T_TRANSFER ? 2 : 3]).slice(26) : null;
  // every recipient of something leaving the wallet: a plain wallet that is not on the allowlist is held
  const seen = new Set();
  for (const [asset, f] of flows) for (const s of f.outTo) {
    if (s === ZERO || s === from || seen.has(s) || listed(s)) continue;
    if (asset === ETH && (!viaContract || s === to)) continue; // a plain ETH send is what the ETH caps are for
    if (seen.size >= 8) break;
    seen.add(s);
    const k = s === to ? toKind : await kind(s), sym = meta.get(asset)?.symbol || "?";
    if (isWallet(k)) add("review", 30, asset === ETH ? `ETH goes to a plain wallet (${short(s)}) through a contract call.` : `Sends ${sym} to a plain wallet (${short(s)}) that is not on your allowlist.`);
    else if (k === "unknown") add("review", 20, `Could not verify the recipient ${short(s)} (chain read failed).`);
  }
  if (viaContract && !directTransfer && ok && anyOut && !anyIn && !approvals.length) add("review", 30, "Assets leave the wallet and nothing comes back.");
  if (to && toKind === "contract" && R.holdNewContractsHours > 0) {
    const age = await ageHours(to, head);
    if (age == null) add("review", 20, `Could not verify when ${short(to)} was deployed (chain read failed).`);
    else if (age < R.holdNewContractsHours) add("review", 20, `The contract was deployed ${fmtAge(age)} ago (your rule holds anything under ${R.holdNewContractsHours} h).`);
  }
  if (R.allowlistOnly) for (const c of new Set([to, recipient].filter(Boolean))) if (!listed(c)) add("review", 25, `${short(c)} is not on your allowlist.`);

  // spend limits
  const maxTx = toWei(R.maxPerTxEth || "0"), cap = toWei(R.dailyCapEth || "0");
  if (maxTx > 0n && outWei > maxTx) add("review", 25, `${eth(outWei)} ETH is over your ${R.maxPerTxEth} ETH per-send cap.`);
  const spent = spent24h(u);
  if (cap > 0n && outWei > 0n && spent + outWei > cap) add("block", 40, `Daily cap: ${eth(spent)} of ${R.dailyCapEth} ETH already went out in the last 24 h; this adds ${eth(outWei)}.`);

  const hasBlock = reasons.some((r) => r.level === "block"), hasReview = reasons.some((r) => r.level === "review");
  const verdict = hasBlock ? "block" : hasReview ? "review" : "allow";
  let risk = Math.min(99, reasons.reduce((s, r) => s + r.pts, 0));
  if (verdict === "allow") risk = Math.min(15, 2 + Number((outWei * 10n) / (maxTx || WEI)));
  return { verdict, risk, reasons: reasons.map(({ level, text }) => ({ level, text })), diff, approvals: apOut, outWei: outWei.toString(), simulated: { block: head, status: ok ? "success" : "reverted", gasUsed: sim.gasUsed ? parseInt(sim.gasUsed, 16) : null } };
}

/* ---------------- activity + held ---------------- */
function log(u, entry) {
  const e = { id: rid(6), at: Date.now(), ...entry };
  u.activity.unshift(e); if (u.activity.length > 500) u.activity.length = 500; save();
  try { statEvent(e.verdict, e.status); } catch {}
  return e;
}
const pub = (a) => { const { raw, ...rest } = a; return rest; };
function pruneHeld(u) { const n = u.held.length; u.held = u.held.filter((h) => Date.now() - h.at < DAY); if (u.held.length !== n) save(); }

// one signed send from any channel → forwarded, held or blocked (one at a time per owner)
export function submitSigned(ctx, raw, via) { return serial(ctx.owner, () => submitNow(ctx, raw, via)); }
async function submitNow(ctx, raw, via) {
  let tx; try { tx = decodeSignedTx(raw); } catch (e) { return { status: "invalid", error: e.message }; }
  if (tx.chainId !== BigInt(CHAIN_ID)) return { status: "invalid", error: tx.chainId === null ? `unprotected transaction (no chain id): sign it for Robinhood Chain (${CHAIN_ID})` : `signed for chain ${tx.chainId}, not Robinhood Chain (${CHAIN_ID})` };
  const r = await analyze({ from: tx.from, to: tx.to, value: tx.value, data: tx.data, gas: tx.gas, gasPrice: tx.gasPrice, maxFeePerGas: tx.maxFeePerGas, maxPriorityFeePerGas: tx.maxPriorityFeePerGas }, ctx.u);
  const base = { via, keyId: ctx.key.id, from: tx.from, to: tx.to, valueEth: eth(tx.value), hash: tx.hash, ...r };
  if (r.verdict === "allow") {
    // the outflow is on the ledger before the broadcast and only comes off when the node clearly refused it
    const id = rid(6); reserve(ctx.u, id, r.outWei);
    const b = await broadcast(raw, tx.hash);
    if (b.ok) { const e = log(ctx.u, { ...base, id, status: "sent", hash: b.hash }); return { status: "sent", hash: e.hash, check: r, id: e.id }; }
    if (!b.maybeSent) unreserve(ctx.u, id);
    const e = log(ctx.u, { ...base, id, status: "failed", error: b.error }); return { status: "failed", error: b.error, check: r, id: e.id };
  }
  if (r.verdict === "review") {
    pruneHeld(ctx.u);
    if (ctx.u.held.length >= MAX_HELD) {
      const rb = { ...r, verdict: "block", reasons: [...r.reasons, { level: "block", text: `${MAX_HELD} sends are already waiting for the owner; release or reject some first.` }] };
      const e = log(ctx.u, { ...base, ...rb, status: "blocked" });
      return { status: "blocked", id: e.id, check: rb };
    }
    const e = log(ctx.u, { ...base, status: "held" });
    ctx.u.held.unshift({ id: e.id, at: e.at, raw, hash: tx.hash, from: tx.from, to: tx.to, valueEth: eth(tx.value), outWei: r.outWei, reasons: r.reasons, diff: r.diff, risk: r.risk });
    save();
    return { status: "held", id: e.id, check: r };
  }
  const e = log(ctx.u, { ...base, status: "blocked" });
  return { status: "blocked", id: e.id, check: r };
}
async function checkOnly(ctx, body, via) {
  if (!body || typeof body !== "object") throw new Error("arguments must be an object");
  if (!isAddr(body.from)) throw new Error("from must be an address");
  if (body.to && !isAddr(body.to)) throw new Error("to must be an address");
  const value = body.value != null ? BigInt(body.value) : toWei(body.value_eth || "0");
  if (value < 0n) throw new Error("value must not be negative");
  if (body.data && !/^0x([0-9a-fA-F]{2})*$/.test(body.data)) throw new Error("data must be 0x-prefixed hex");
  const r = await analyze({ from: body.from, to: body.to || null, value, data: body.data || "0x" }, ctx.u);
  const e = log(ctx.u, { via, keyId: ctx.key.id, from: lc(body.from), to: body.to ? lc(body.to) : null, valueEth: eth(value), status: "checked", ...r });
  return { id: e.id, ...r };
}

/* ---------------- REST ---------------- */
const RATE = 120, rateMsg = "slow down: 120 calls a minute per key";
const keyed = (fn) => async (req, res, ip, url, m) => {
  const ctx = authKey(bearer(req) || (m && m[1]));
  if (!ctx) return send(res, 401, { error: "missing or unknown Vigil key (Authorization: Bearer vgl_…)" });
  if (limited(ctx.key.id, "fw", RATE)) return send(res, 429, { error: rateMsg });
  return fn(req, res, ctx, url, m);
};
const jsonBody = async (req) => { try { return JSON.parse((await readBody(req, 128 * 1024)) || "{}"); } catch { return null; } };

route("POST", /^\/api\/v1\/check$/, keyed(async (req, res, ctx) => {
  const b = await jsonBody(req); if (!b) return send(res, 400, { error: "body must be JSON" });
  try { send(res, 200, await checkOnly(ctx, b, "rest")); } catch (e) { send(res, 400, { error: e.message }); }
}));
route("POST", /^\/api\/v1\/submit$/, keyed(async (req, res, ctx) => {
  const b = await jsonBody(req); if (!b || !/^0x[0-9a-fA-F]+$/.test(b.raw || "")) return send(res, 400, { error: "body must be JSON with raw: the signed transaction hex" });
  const r = await submitSigned(ctx, b.raw, "rest");
  send(res, r.status === "invalid" ? 400 : 200, r);
}));
route("GET", /^\/api\/v1\/activity$/, keyed(async (req, res, ctx, url) => {
  const n = Math.min(200, +(url.searchParams.get("limit") || 50));
  send(res, 200, { activity: ctx.u.activity.slice(0, n).map(pub) });
}));

/* ---------------- RPC proxy: /api/rpc/<key> ---------------- */
const PASS = new Set(["eth_chainId", "net_version", "eth_blockNumber", "eth_getBlockByNumber", "eth_getBlockByHash", "eth_gasPrice", "eth_maxPriorityFeePerGas", "eth_feeHistory", "eth_call", "eth_estimateGas", "eth_getCode", "eth_getBalance", "eth_getStorageAt", "eth_getTransactionCount", "eth_getTransactionByHash", "eth_getTransactionReceipt", "eth_getLogs", "web3_clientVersion"]);
const LOG_SPAN = 10_000;
// eth_getLogs passes through for at most LOG_SPAN blocks (or one block hash) per call
async function logsProblem(params) {
  const f = Array.isArray(params) ? params[0] : null;
  if (!f || typeof f !== "object") return "eth_getLogs needs a filter object";
  if (f.blockHash) return null;
  const head = parseInt(await cachedHead(), 16);
  const n = (b) => (b == null || ["latest", "pending", "safe", "finalized"].includes(b) ? head : b === "earliest" ? 0 : /^0x[0-9a-fA-F]{1,16}$/.test(b) ? parseInt(b, 16) : NaN);
  const a = n(f.fromBlock), z = n(f.toBlock);
  if (!Number.isFinite(a) || !Number.isFinite(z) || a > z) return "eth_getLogs: bad block range";
  if (z - a > LOG_SPAN) return `eth_getLogs through Vigil covers at most ${LOG_SPAN.toLocaleString("en-US")} blocks per call`;
  return null;
}
async function rpcOne(ctx, m) {
  const out = (o) => ({ jsonrpc: "2.0", id: m?.id ?? null, ...o });
  if (!m || typeof m !== "object" || m.jsonrpc !== "2.0" || typeof m.method !== "string") return out({ error: { code: -32600, message: "invalid request" } });
  if (m.method === "eth_sendRawTransaction") {
    const r = await submitSigned(ctx, (Array.isArray(m.params) ? m.params : [])[0], "rpc");
    if (r.status === "sent") return out({ result: r.hash });
    if (r.status === "invalid") return out({ error: { code: -32602, message: r.error } });
    if (r.status === "failed") return out({ error: { code: -32000, message: r.error } });
    return out({ error: { code: -32003, message: r.status === "held" ? "held by vigil" : "blocked by vigil", data: { verdict: r.check.verdict, risk: r.check.risk, reasons: r.check.reasons.map((x) => x.text), id: r.id } } });
  }
  if (/^eth_(sendTransaction|sign|signTransaction|signTypedData.*)$|^personal_/.test(m.method)) return out({ error: { code: -32601, message: "Vigil never signs. Sign locally and send with eth_sendRawTransaction." } });
  if (!PASS.has(m.method)) return out({ error: { code: -32601, message: "method not available through Vigil" } });
  const params = Array.isArray(m.params) ? m.params : [];
  if (m.method === "eth_getLogs") { const p = await logsProblem(params); if (p) return out({ error: { code: -32005, message: p } }); }
  try { return out({ result: await withPrio("mid", () => rpc(m.method, params)) }); } catch (e) { return out({ error: { code: e.code || -32603, message: e.message } }); }
}
// batch items run one after another, and every item after the first counts against the key's rate limit
async function batch(ctx, msgs, one, limitErr) {
  const outs = [];
  for (let i = 0; i < msgs.length; i++) outs.push(i && limited(ctx.key.id, "fw", RATE) ? limitErr(msgs[i]) : await one(ctx, msgs[i]));
  return outs;
}
route("POST", /^\/api\/rpc\/(vgl_[A-Za-z0-9_-]+)$/, keyed(async (req, res, ctx) => {
  let msg; try { msg = JSON.parse(await readBody(req, 256 * 1024)); } catch { return send(res, 200, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  if (Array.isArray(msg)) {
    if (msg.length > 50) return send(res, 200, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "batch too large" } });
    return send(res, 200, await batch(ctx, msg, rpcOne, (m) => ({ jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32005, message: rateMsg } })));
  }
  send(res, 200, await rpcOne(ctx, msg));
}));

/* ---------------- MCP (streamable HTTP, JSON responses) ---------------- */
const TX_PROPS = { from: { type: "string", description: "sender address (your agent's wallet)" }, to: { type: "string", description: "target address; omit for a contract deploy" }, value_eth: { type: "string", description: "ETH value, e.g. \"0.1\"" }, data: { type: "string", description: "calldata hex, 0x for none" } };
const TOOLS = [
  { name: "simulate_tx", description: "Replay an unsigned transaction on a fork of Robinhood Chain and get Vigil's verdict (allow / review / block), risk score, balance changes, approvals and reasons. Call this before signing anything.", inputSchema: { type: "object", properties: TX_PROPS, required: ["from"] } },
  { name: "submit_signed_tx", description: "Hand Vigil a signed transaction. Allowed sends are broadcast; risky ones are held for the owner or blocked, with reasons.", inputSchema: { type: "object", properties: { raw: { type: "string", description: "signed transaction hex" } }, required: ["raw"] } },
  { name: "check_approvals", description: "List the open token approvals of an address on Robinhood Chain (who can still move its tokens).", inputSchema: { type: "object", properties: { address: { type: "string" } }, required: ["address"] } },
  { name: "get_rules", description: "Read the spending rules the owner set for this key: per-send cap, daily cap, allowlist and holds.", inputSchema: { type: "object", properties: {} } },
  { name: "get_activity", description: "Recent sends and checks with their verdicts.", inputSchema: { type: "object", properties: { limit: { type: "number" } } } },
  { name: "risk_score", description: "Quick risk score (0–99) and the top reasons for an unsigned transaction.", inputSchema: { type: "object", properties: TX_PROPS, required: ["from"] } },
  { name: "explain_verdict", description: "Explain an earlier verdict in plain words, by its activity id.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
];
const text = (o, isError) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o, null, 2) }], ...(isError ? { isError: true } : {}) });
async function callTool(ctx, name, a = {}) {
  if (!a || typeof a !== "object") a = {};
  switch (name) {
    case "simulate_tx": return text(await checkOnly(ctx, a, "mcp"));
    case "risk_score": { const r = await checkOnly(ctx, a, "mcp"); return text({ verdict: r.verdict, risk: r.risk, reasons: r.reasons.map((x) => x.text).slice(0, 3) }); }
    case "submit_signed_tx": { const r = await submitSigned(ctx, a.raw || "", "mcp"); return text(r, r.status !== "sent"); }
    case "check_approvals": if (!isAddr(a.address)) return text("address must be 0x + 40 hex", true); return text(await withPrio("mid", () => scanApprovals(a.address)));
    case "get_rules": return text(ctx.u.rules);
    case "get_activity": return text(ctx.u.activity.slice(0, Math.min(50, a.limit || 10)).map(pub));
    case "explain_verdict": {
      const e = ctx.u.activity.find((x) => x.id === a.id); if (!e) return text("no activity with that id", true);
      const head = { allow: "Allowed", review: "Held for the owner", block: "Blocked" }[e.verdict] || e.verdict;
      return text(`${head} (risk ${e.risk}/99): ${e.valueEth} ETH from ${e.from} to ${e.to || "a new contract"}.\n` + (e.reasons?.length ? e.reasons.map((r) => `- ${r.level}: ${r.text}`).join("\n") : "- nothing out of the ordinary") + (e.diff?.length ? "\nOn the fork: " + e.diff.map((d) => `${d.dir === "out" ? "−" : "+"}${d.amount} ${d.symbol}`).join(", ") : ""));
    }
  }
  return null;
}
async function mcpOne(ctx, m) {
  if (!m || typeof m !== "object") return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } };
  const out = (o) => ({ jsonrpc: "2.0", id: m.id, ...o });
  if (m.id === undefined) return null; // notification
  switch (m.method) {
    case "initialize": return out({ result: { protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "vigil", version: "0.1.0" }, instructions: "Vigil checks transactions on Robinhood Chain before they are signed. Call simulate_tx before signing; send signed bytes with submit_signed_tx. Never ask the user for a private key." } });
    case "ping": return out({ result: {} });
    case "tools/list": return out({ result: { tools: TOOLS } });
    case "tools/call": {
      try { const r = await callTool(ctx, m.params?.name, m.params?.arguments || {}); return r ? out({ result: r }) : out({ error: { code: -32602, message: "unknown tool " + m.params?.name } }); }
      catch (e) { return out({ result: text(e.message, true) }); }
    }
    default: return out({ error: { code: -32601, message: "method not found" } });
  }
}
const MCP_BATCH = 20;
route("POST", /^\/api\/mcp$/, keyed(async (req, res, ctx) => {
  let msg; try { msg = JSON.parse(await readBody(req, 256 * 1024)); } catch { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  if (Array.isArray(msg)) {
    if (msg.length > MCP_BATCH) return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: `batch too large (at most ${MCP_BATCH})` } });
    const r = (await batch(ctx, msg, mcpOne, (m) => (m && typeof m === "object" && m.id !== undefined ? { jsonrpc: "2.0", id: m.id, error: { code: -32005, message: rateMsg } } : null))).filter(Boolean);
    return r.length ? send(res, 200, r) : (res.writeHead(202), res.end());
  }
  const r = await mcpOne(ctx, msg);
  if (!r) { res.writeHead(202); return res.end(); }
  send(res, 200, r);
}));
route("GET", /^\/api\/mcp$/, async (req, res) => send(res, 405, { error: "POST JSON-RPC to this endpoint (MCP streamable HTTP, no SSE stream)" }, { allow: "POST" }));

/* ---------------- app: sign-in with an Ethereum signature ---------------- */
// The domain in the message is fixed (PUBLIC_ORIGIN, comma-separated if the site has more than one name), not taken
// from whatever Host a request claims. Plain localhost keeps its own name for development.
const ORIGINS = (process.env.PUBLIC_ORIGIN || "https://vigilshield.xyz").split(",").map((o) => { try { const u = new URL(o.trim()); return { host: u.host.toLowerCase(), proto: u.protocol.slice(0, -1) }; } catch { return null; } }).filter(Boolean);
if (!ORIGINS.length) ORIGINS.push({ host: "vigilshield.xyz", proto: "https" });
const isLocal = (h) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h);
function signInOrigin(req) {
  const h = String(req.headers.host || "").toLowerCase();
  if (isLocal(h)) return { host: h, proto: "http" };
  return ORIGINS.find((o) => o.host === h) || ORIGINS[0];
}
// pending sign-ins, keyed by nonce; each address may have a few open at once, so asking for someone else's
// address cannot cancel theirs
const NONCE_TTL = 600_000, NONCES_PER_ADDR = 10;
const nonces = new Map(), byAddr = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [n, e] of nonces) if (e.exp < now) nonces.delete(n);
  for (const [a, l] of byAddr) { const k = l.filter((n) => nonces.has(n)); if (k.length) byAddr.set(a, k); else byAddr.delete(a); }
}, 60_000).unref();
const cookies = (req) => Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((x) => x[0]));
function session(req) {
  const t = cookies(req).vgs; if (!t) return null;
  const s = db.sessions[sha(t)]; if (!s || s.exp < Date.now()) return null;
  return { owner: s.owner, u: user(s.owner) };
}
const secure = (req) => !isLocal(req.headers.host || "");
route("GET", /^\/api\/auth\/nonce$/, async (req, res, ip, url) => {
  const a = url.searchParams.get("address"); if (!isAddr(a)) return send(res, 400, { error: "address required" });
  if (limited(ip, "nonce", 30) || limited(lc(a), "nonce-addr", 20)) return send(res, 429, { error: "slow down" });
  const o = signInOrigin(req), nonce = rid(12);
  const message = `${o.host} wants you to sign in with your Ethereum account:\n${a}\n\nSign in to Vigil. This signature is free and cannot move funds.\n\nURI: ${o.proto}://${o.host}\nVersion: 1\nChain ID: ${CHAIN_ID}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
  capSet(nonces, nonce, { addr: lc(a), message, exp: Date.now() + NONCE_TTL }, 50_000);
  const l = (byAddr.get(lc(a)) || []).filter((n) => nonces.has(n)); l.push(nonce); byAddr.set(lc(a), l.slice(-NONCES_PER_ADDR));
  send(res, 200, { message });
});
route("POST", /^\/api\/auth\/verify$/, async (req, res, ip) => {
  if (limited(ip, "verify", 20)) return send(res, 429, { error: "slow down" });
  const b = await jsonBody(req); if (!b || !isAddr(b.address)) return send(res, 400, { error: "address and signature required" });
  const addr = lc(b.address), now = Date.now();
  const open = (byAddr.get(addr) || []).filter((n) => { const e = nonces.get(n); return e && e.exp >= now && e.addr === addr; });
  if (!open.length) return send(res, 400, { error: "sign-in expired, try again" });
  let who = null, used = null;
  for (const n of open.reverse()) { let w = null; try { w = recoverPersonal(nonces.get(n).message, String(b.signature || "")); } catch {} if (w === addr) { who = w; used = n; break; } }
  if (!who) return send(res, 401, { error: "signature does not match the address" });
  nonces.delete(used); byAddr.set(addr, (byAddr.get(addr) || []).filter((n) => n !== used));
  const t = rid(24); db.sessions[sha(t)] = { owner: who, exp: Date.now() + 7 * DAY };
  for (const [k, s] of Object.entries(db.sessions)) if (s.exp < Date.now()) delete db.sessions[k];
  user(who); save();
  send(res, 200, { ok: true, address: who }, { "set-cookie": `vgs=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secure(req) ? "; Secure" : ""}` });
});
route("POST", /^\/api\/auth\/logout$/, async (req, res) => {
  const t = cookies(req).vgs; if (t) { delete db.sessions[sha(t)]; save(); }
  send(res, 200, { ok: true }, { "set-cookie": "vgs=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" });
});

// owner API: cookie session + a custom header (blocks cross-site form posts)
const owned = (fn) => async (req, res, ip, url, m) => {
  const s = session(req); if (!s) return send(res, 401, { error: "sign in first" });
  if (req.method !== "GET" && req.headers["x-vigil"] !== "1") return send(res, 403, { error: "missing x-vigil header" });
  if (limited(ip, "app", 240)) return send(res, 429, { error: "slow down" });
  return fn(req, res, s, url, m);
};
const keyPub = (k) => ({ id: k.id, label: k.label, prefix: k.prefix, created: k.created, last: k.last || null });
route("GET", /^\/api\/app\/state$/, owned(async (req, res, s) => {
  pruneHeld(s.u);
  send(res, 200, { address: s.owner, rules: s.u.rules, keys: s.u.keys.map(keyPub), held: s.u.held.map(pub), activity: s.u.activity.slice(0, 100).map(pub), outflow24h: eth(spent24h(s.u)) });
}));
route("POST", /^\/api\/app\/keys$/, owned(async (req, res, s) => {
  const b = (await jsonBody(req)) || {};
  if (s.u.keys.length >= 10) return send(res, 400, { error: "at most 10 keys; revoke one first" });
  const key = "vgl_" + rid(24), k = { id: rid(5), label: String(b.label || "agent").slice(0, 40), prefix: key.slice(0, 10), hash: sha(key), created: Date.now() };
  s.u.keys.push(k); keyIndex.set(k.hash, { owner: s.owner, id: k.id }); save();
  send(res, 200, { key, ...keyPub(k) });
}));
route("DELETE", /^\/api\/app\/keys\/([\w-]+)$/, owned(async (req, res, s, url, m) => {
  const k = s.u.keys.find((x) => x.id === m[1]); if (!k) return send(res, 404, { error: "no such key" });
  s.u.keys = s.u.keys.filter((x) => x !== k); keyIndex.delete(k.hash); save();
  send(res, 200, { ok: true });
}));
route("PUT", /^\/api\/app\/rules$/, owned(async (req, res, s) => {
  const b = await jsonBody(req); if (!b) return send(res, 400, { error: "body must be JSON" });
  const r = { ...s.u.rules };
  try {
    if (b.maxPerTxEth != null) { toWei(b.maxPerTxEth); r.maxPerTxEth = String(b.maxPerTxEth); }
    if (b.dailyCapEth != null) { toWei(b.dailyCapEth); r.dailyCapEth = String(b.dailyCapEth); }
    if (b.blockUnlimited != null) r.blockUnlimited = !!b.blockUnlimited;
    if (b.allowlistOnly != null) r.allowlistOnly = !!b.allowlistOnly;
    if (b.holdNewContractsHours != null) { const h = Number(b.holdNewContractsHours); if (!(h >= 0 && h <= 8760)) throw new Error("hold hours must be 0–8760"); r.holdNewContractsHours = h; }
    if (b.allowlist != null) { if (!Array.isArray(b.allowlist) || b.allowlist.length > 200 || !b.allowlist.every(isAddr)) throw new Error("allowlist must be a list of addresses"); r.allowlist = [...new Set(b.allowlist.map(lc))]; }
  } catch (e) { return send(res, 400, { error: e.message }); }
  s.u.rules = r; save(); send(res, 200, { rules: r });
}));
route("POST", /^\/api\/app\/held\/([\w-]+)\/(release|reject)$/, owned((req, res, s, url, m) => serial(s.owner, async () => {
  const h = s.u.held.find((x) => x.id === m[1]); if (!h) return send(res, 404, { error: "nothing held with that id (it may have expired)" });
  s.u.held = s.u.held.filter((x) => x !== h);
  const a = s.u.activity.find((x) => x.id === h.id);
  if (Date.now() - h.at >= DAY) { if (a) a.status = "rejected"; save(); return send(res, 200, { ok: false, status: "expired", error: "this send was held for more than 24 h and has expired; ask the agent to sign it again" }); }
  if (m[2] === "reject") { if (a) a.status = "rejected"; save(); return send(res, 200, { ok: true, status: "rejected" }); }
  const lid = "rel-" + h.id; reserve(s.u, lid, h.outWei ?? a?.outWei ?? "0");
  const b = await broadcast(h.raw, h.hash);
  if (b.ok) { if (a) { a.status = "released"; a.hash = b.hash; } save(); return send(res, 200, { ok: true, status: "released", hash: b.hash }); }
  if (!b.maybeSent) unreserve(s.u, lid);
  if (a) { a.status = "failed"; a.error = b.error; } save(); send(res, 200, { ok: false, status: "failed", error: b.error });
})));
