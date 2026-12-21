// Vigil firewall: every send is replayed on a fork of the chain head (eth_simulateV1), its asset moves and approvals
// are read, its outflow is counted against the owner's rules, and it gets a verdict: allow, review (held) or block.
// Ways in, all with the same key and rules:  REST /api/v1/*   ·   RPC proxy /api/rpc/<key>   ·   MCP /api/mcp
// The owner manages keys, rules, held sends and the log from /app (sign-in with an Ethereum signature).
// Vigil never holds or asks for a private key: agents sign locally and hand over signed bytes.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { rpc, headHex as cachedHead, route, send, readBody, limited, kindOf, tokenMeta, fmtUnits, bornAt, scanApprovals, CHAIN_ID } from "./server.mjs";
import { decodeSignedTx, recoverPersonal } from "./crypto.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(process.env.DATA_DIR || path.join(HERE, "data"));
const DB_FILE = path.join(DATA, "firewall.json");
const ETH = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"; // eth_simulateV1 traceTransfers reports native moves from this address
const T_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const T_APPROVAL_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const WEI = 10n ** 18n;
const lc = (a) => (a || "").toLowerCase();
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a || "");
const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
const eth = (wei) => fmtUnits(wei < 0n ? -wei : wei, 18);
const toWei = (s) => { s = String(s ?? "0").trim(); if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("bad ETH amount: " + s); const [i, f = ""] = s.split("."); return BigInt(i) * WEI + BigInt((f + "0".repeat(18)).slice(0, 18)); };
const rid = (n = 9) => crypto.randomBytes(n).toString("base64url");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/* ---------------- store ---------------- */
export const DEFAULT_RULES = { maxPerTxEth: "1", dailyCapEth: "2.5", blockUnlimited: true, holdNewContractsHours: 24, allowlistOnly: false, allowlist: [] };
let db = { users: {}, sessions: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); } catch {}
db.users ||= {}; db.sessions ||= {};
const keyIndex = new Map();
for (const [owner, u] of Object.entries(db.users)) for (const k of u.keys || []) keyIndex.set(k.hash, { owner, id: k.id });
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(DB_FILE + ".tmp", JSON.stringify(db)); fs.renameSync(DB_FILE + ".tmp", DB_FILE); } catch (e) { console.error("firewall save failed", e.message); } }, 300);
}
function user(owner) {
  owner = lc(owner);
  return (db.users[owner] ||= { rules: { ...DEFAULT_RULES }, keys: [], activity: [], held: [] });
}
function authKey(key) {
  if (!/^vgl_[A-Za-z0-9_-]{20,64}$/.test(key || "")) return null;
  const hit = keyIndex.get(sha(key)); if (!hit) return null;
  const u = db.users[hit.owner], k = u && u.keys.find((x) => x.id === hit.id);
  if (!k) return null;
  k.last = Date.now(); save();
  return { owner: hit.owner, u, key: k };
}
const bearer = (req) => (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();

/* ---------------- chain helpers (cached) ---------------- */
const kindCache = new Map();
async function kind(a) {
  const h = kindCache.get(a); if (h && Date.now() - h.t < 600_000) return h.v;
  let v = "unknown"; try { v = await kindOf(a); } catch {}
  kindCache.set(a, { v, t: Date.now() }); return v;
}
const ageCache = new Map();
async function ageHours(addr, head) {
  if (ageCache.has(addr)) return ageCache.get(addr);
  try {
    const b = await bornAt(addr, head);
    const [hb, bb] = await Promise.all([rpc("eth_getBlockByNumber", ["0x" + head.toString(16), false]), rpc("eth_getBlockByNumber", ["0x" + b.toString(16), false])]);
    const h = (parseInt(hb.timestamp, 16) - parseInt(bb.timestamp, 16)) / 3600;
    ageCache.set(addr, h); return h;
  } catch { return null; }
}
const fmtAge = (h) => (h < 1 ? Math.max(1, Math.round(h * 60)) + " min" : h < 48 ? Math.round(h) + " h" : Math.round(h / 24) + " days");

/* ---------------- the check ---------------- */
// tx: { from, to, value (wei bigint), data }  →  { verdict, risk, reasons, diff, approvals, outWei, simulated }
export async function analyze(tx, u) {
  const R = u.rules || DEFAULT_RULES, from = lc(tx.from), to = tx.to ? lc(tx.to) : null;
  const reasons = [], add = (level, pts, text) => reasons.push({ level, pts, text });
  const headHex = await cachedHead(), head = parseInt(headHex, 16);
  const call = { from, value: "0x" + tx.value.toString(16), data: tx.data || "0x" };
  if (to) call.to = to;
  // simulate as if the wallet could pay, so the verdict shows what the send would do; a shortfall is its own reason
  let bal = 0n; try { bal = BigInt(await rpc("eth_getBalance", [from, headHex])); } catch {}
  if (bal < tx.value) add("review", 15, `The wallet holds ${eth(bal)} ETH; this send needs ${eth(tx.value)} ETH plus gas.`);
  const over = bal < tx.value + WEI ? { [from]: { balance: "0x" + (tx.value + WEI).toString(16) } } : undefined;
  let sim;
  try {
    const r = await rpc("eth_simulateV1", [{ blockStateCalls: [{ calls: [call], ...(over ? { stateOverrides: over } : {}) }], traceTransfers: true, validation: false }, headHex]);
    sim = r[0].calls[0];
  } catch (e) { sim = { status: "0x0", error: { message: e.message }, logs: [] }; }
  const ok = sim.status === "0x1";
  if (!ok) add("block", 60, `Reverts on the fork${sim.error?.message ? ": " + String(sim.error.message).slice(0, 120) : ""}. It would fail on chain and burn gas.`);

  // asset moves for `from`
  const flows = new Map(); // asset -> { in, out, nft }
  const flow = (a) => (flows.has(a) || flows.set(a, { in: 0n, out: 0n, nftIn: 0, nftOut: 0, outTo: new Set() }), flows.get(a));
  const approvals = [];
  for (const l of sim.logs || []) {
    const t0 = l.topics?.[0], asset = lc(l.address);
    if (t0 === T_TRANSFER && l.topics.length >= 3) {
      const a = "0x" + l.topics[1].slice(26), b = "0x" + l.topics[2].slice(26), nft = l.topics.length === 4;
      const v = nft ? 1n : BigInt(l.data && l.data !== "0x" ? l.data.slice(0, 66) : "0x0");
      if (a === from) { const f = flow(asset); if (nft) f.nftOut++; else f.out += v; f.outTo.add(b); }
      if (b === from) { const f = flow(asset); if (nft) f.nftIn++; else f.in += v; }
    } else if (t0 === T_APPROVAL && l.topics.length >= 3 && "0x" + l.topics[1].slice(26) === from) {
      const spender = "0x" + l.topics[2].slice(26), v = l.topics.length === 4 ? 1n : BigInt(l.data && l.data !== "0x" ? l.data.slice(0, 66) : "0x0");
      if (v > 0n) approvals.push({ token: asset, spender, value: v, all: false });
    } else if (t0 === T_APPROVAL_ALL && l.topics.length >= 3 && "0x" + l.topics[1].slice(26) === from) {
      if (l.data && BigInt(l.data.slice(0, 66)) !== 0n) approvals.push({ token: asset, spender: "0x" + l.topics[2].slice(26), value: 0n, all: true });
    }
  }

  const diff = [];
  let outWei = flows.get(ETH)?.out || 0n;
  for (const [asset, f] of flows) {
    const m = asset === ETH ? { symbol: "ETH", decimals: 18 } : await tokenMeta(asset).catch(() => ({ symbol: "?", decimals: 18 }));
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
    const unlimited = a.all || a.value >= 1n << 128n;
    apOut.push({ token: a.token, symbol: m.symbol, spender: a.spender, spenderKind: sk, amount: a.all ? "all items" : unlimited ? "unlimited" : fmtUnits(a.value, m.decimals) });
    const allowed = R.allowlist?.map(lc).includes(lc(a.spender));
    if (sk === "wallet") add("block", 55, `Approves ${a.all ? "all your " + m.symbol + " items" : (unlimited ? "unlimited " : "") + m.symbol} to a plain wallet (${short(a.spender)}). That is how drainers work.`);
    else if (unlimited && R.blockUnlimited && !allowed) add("block", 45, `Unlimited ${m.symbol} approval to ${short(a.spender)}. Your rules block unlimited approvals.`);
    else if (unlimited && !allowed) add("review", 25, `Unlimited ${m.symbol} approval to ${short(a.spender)}.`);
  }

  // where the assets go
  const toKind = to ? await kind(to) : "contract";
  const directTransfer = to && flows.has(to) && !flows.get(to).in && (sim.logs || []).length === 1; // plain token.transfer()
  if (to && toKind === "contract" && !directTransfer) {
    const sinks = new Set(); for (const f of flows.values()) for (const t of f.outTo) sinks.add(t);
    for (const s of sinks) { if (s === to || s === "0x0000000000000000000000000000000000000000") continue; if ((await kind(s)) === "wallet" && !R.allowlist?.map(lc).includes(s)) { add("review", 30, `Assets go to a plain wallet (${short(s)}) through a contract call.`); break; } }
    if (ok && anyOut && !anyIn && !approvals.length) add("review", 30, "Assets leave the wallet and nothing comes back.");
    const age = await ageHours(to, head);
    if (age != null && R.holdNewContractsHours > 0 && age < R.holdNewContractsHours) add("review", 20, `The contract was deployed ${fmtAge(age)} ago (your rule holds anything under ${R.holdNewContractsHours} h).`);
  }
  if (R.allowlistOnly && to && !R.allowlist?.map(lc).includes(to)) add("review", 25, `${short(to)} is not on your allowlist.`);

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
function spent24h(u) {
  const since = Date.now() - 86_400_000; let s = 0n;
  for (const a of u.activity) if (a.at > since && (a.status === "sent" || a.status === "released")) s += BigInt(a.outWei || "0");
  return s;
}

/* ---------------- activity + held ---------------- */
function log(u, entry) {
  const e = { id: rid(6), at: Date.now(), ...entry };
  u.activity.unshift(e); if (u.activity.length > 500) u.activity.length = 500; save();
  return e;
}
const pub = (a) => { const { raw, ...rest } = a; return rest; };

// one signed send from any channel → forwarded, held or blocked
export async function submitSigned(ctx, raw, via) {
  let tx; try { tx = decodeSignedTx(raw); } catch (e) { return { status: "invalid", error: e.message }; }
  if (tx.chainId !== null && Number(tx.chainId) !== CHAIN_ID) return { status: "invalid", error: `signed for chain ${tx.chainId}, not Robinhood Chain (${CHAIN_ID})` };
  const r = await analyze({ from: tx.from, to: tx.to, value: tx.value, data: tx.data }, ctx.u);
  const base = { via, keyId: ctx.key.id, from: tx.from, to: tx.to, valueEth: eth(tx.value), hash: tx.hash, ...r };
  if (r.verdict === "allow") {
    try { const h = await rpc("eth_sendRawTransaction", [raw]); const e = log(ctx.u, { ...base, status: "sent", hash: h || tx.hash }); return { status: "sent", hash: e.hash, check: r, id: e.id }; }
    catch (err) { const e = log(ctx.u, { ...base, status: "failed", error: err.message }); return { status: "failed", error: err.message, check: r, id: e.id }; }
  }
  if (r.verdict === "review") {
    const e = log(ctx.u, { ...base, status: "held" });
    ctx.u.held.unshift({ id: e.id, at: e.at, raw, hash: tx.hash, from: tx.from, to: tx.to, valueEth: eth(tx.value), reasons: r.reasons, diff: r.diff, risk: r.risk });
    ctx.u.held = ctx.u.held.filter((h) => Date.now() - h.at < 86_400_000); save();
    return { status: "held", id: e.id, check: r };
  }
  const e = log(ctx.u, { ...base, status: "blocked" });
  return { status: "blocked", id: e.id, check: r };
}
async function checkOnly(ctx, body, via) {
  if (!isAddr(body.from)) throw new Error("from must be an address");
  if (body.to && !isAddr(body.to)) throw new Error("to must be an address");
  const value = body.value != null ? BigInt(body.value) : toWei(body.value_eth || "0");
  const r = await analyze({ from: body.from, to: body.to || null, value, data: body.data || "0x" }, ctx.u);
  const e = log(ctx.u, { via, keyId: ctx.key.id, from: lc(body.from), to: body.to ? lc(body.to) : null, valueEth: eth(value), status: "checked", ...r });
  return { id: e.id, ...r };
}

/* ---------------- REST ---------------- */
const keyed = (fn) => async (req, res, ip, url, m) => {
  const ctx = authKey(bearer(req) || (m && m[1]));
  if (!ctx) return send(res, 401, { error: "missing or unknown Vigil key (Authorization: Bearer vgl_…)" });
  if (limited(ctx.key.id, "fw", 120)) return send(res, 429, { error: "slow down: 120 calls a minute per key" });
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
const PASS = new Set(["eth_chainId", "net_version", "eth_blockNumber", "eth_getBlockByNumber", "eth_getBlockByHash", "eth_gasPrice", "eth_maxPriorityFeePerGas", "eth_feeHistory", "eth_call", "eth_estimateGas", "eth_getCode", "eth_getBalance", "eth_getStorageAt", "eth_getTransactionCount", "eth_getTransactionByHash", "eth_getTransactionReceipt", "eth_getLogs", "eth_simulateV1", "web3_clientVersion"]);
async function rpcOne(ctx, m) {
  const out = (o) => ({ jsonrpc: "2.0", id: m?.id ?? null, ...o });
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return out({ error: { code: -32600, message: "invalid request" } });
  if (m.method === "eth_sendRawTransaction") {
    const r = await submitSigned(ctx, (m.params || [])[0], "rpc");
    if (r.status === "sent") return out({ result: r.hash });
    if (r.status === "invalid") return out({ error: { code: -32602, message: r.error } });
    if (r.status === "failed") return out({ error: { code: -32000, message: r.error } });
    return out({ error: { code: -32003, message: r.status === "held" ? "held by vigil" : "blocked by vigil", data: { verdict: r.check.verdict, risk: r.check.risk, reasons: r.check.reasons.map((x) => x.text), id: r.id } } });
  }
  if (/^eth_(sendTransaction|sign|signTransaction|signTypedData.*)$|^personal_/.test(m.method)) return out({ error: { code: -32601, message: "Vigil never signs. Sign locally and send with eth_sendRawTransaction." } });
  if (!PASS.has(m.method)) return out({ error: { code: -32601, message: "method not available through Vigil" } });
  try { return out({ result: await rpc(m.method, m.params || []) }); } catch (e) { return out({ error: { code: e.code || -32603, message: e.message } }); }
}
route("POST", /^\/api\/rpc\/(vgl_[A-Za-z0-9_-]+)$/, keyed(async (req, res, ctx) => {
  let msg; try { msg = JSON.parse(await readBody(req, 256 * 1024)); } catch { return send(res, 200, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  if (Array.isArray(msg)) { if (msg.length > 50) return send(res, 200, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "batch too large" } }); return send(res, 200, await Promise.all(msg.map((x) => rpcOne(ctx, x)))); }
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
  switch (name) {
    case "simulate_tx": return text(await checkOnly(ctx, a, "mcp"));
    case "risk_score": { const r = await checkOnly(ctx, a, "mcp"); return text({ verdict: r.verdict, risk: r.risk, reasons: r.reasons.map((x) => x.text).slice(0, 3) }); }
    case "submit_signed_tx": { const r = await submitSigned(ctx, a.raw || "", "mcp"); return text(r, r.status !== "sent"); }
    case "check_approvals": if (!isAddr(a.address)) return text("address must be 0x + 40 hex", true); return text(await scanApprovals(a.address));
    case "get_rules": return text(ctx.u.rules);
    case "get_activity": return text(ctx.u.activity.slice(0, Math.min(50, a.limit || 10)).map(pub));
    case "explain_verdict": {
      const e = ctx.u.activity.find((x) => x.id === a.id); if (!e) return text("no activity with that id", true);
      const head = { allow: "Allowed", review: "Held for the owner", block: "Blocked" }[e.verdict] || e.verdict;
      return text(`${head} (risk ${e.risk}/99): ${e.valueEth} ETH from ${e.from} to ${e.to || "a new contract"}.\n` + (e.reasons.length ? e.reasons.map((r) => `- ${r.level}: ${r.text}`).join("\n") : "- nothing out of the ordinary") + (e.diff?.length ? "\nOn the fork: " + e.diff.map((d) => `${d.dir === "out" ? "−" : "+"}${d.amount} ${d.symbol}`).join(", ") : ""));
    }
  }
  return null;
}
async function mcpOne(ctx, m) {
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
route("POST", /^\/api\/mcp$/, keyed(async (req, res, ctx) => {
  let msg; try { msg = JSON.parse(await readBody(req, 256 * 1024)); } catch { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  if (Array.isArray(msg)) { const r = (await Promise.all(msg.map((x) => mcpOne(ctx, x)))).filter(Boolean); return r.length ? send(res, 200, r) : (res.writeHead(202), res.end()); }
  const r = await mcpOne(ctx, msg);
  if (!r) { res.writeHead(202); return res.end(); }
  send(res, 200, r);
}));
route("GET", /^\/api\/mcp$/, async (req, res) => send(res, 405, { error: "POST JSON-RPC to this endpoint (MCP streamable HTTP, no SSE stream)" }, { allow: "POST" }));

/* ---------------- app: sign-in with an Ethereum signature ---------------- */
const nonces = new Map();
const cookies = (req) => Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((x) => x[0]));
function session(req) {
  const t = cookies(req).vgs; if (!t) return null;
  const s = db.sessions[sha(t)]; if (!s || s.exp < Date.now()) return null;
  return { owner: s.owner, u: user(s.owner) };
}
const secure = (req) => !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || "");
route("GET", /^\/api\/auth\/nonce$/, async (req, res, ip, url) => {
  const a = url.searchParams.get("address"); if (!isAddr(a)) return send(res, 400, { error: "address required" });
  if (limited(ip, "nonce", 30)) return send(res, 429, { error: "slow down" });
  const host = String(req.headers.host || "vigilshield.xyz").replace(/[^\w.:-]/g, ""), nonce = rid(12);
  const message = `${host} wants you to sign in with your Ethereum account:\n${a}\n\nSign in to Vigil. This signature is free and cannot move funds.\n\nURI: ${secure(req) ? "https" : "http"}://${host}\nVersion: 1\nChain ID: ${CHAIN_ID}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
  nonces.set(lc(a), { message, exp: Date.now() + 600_000 });
  send(res, 200, { message });
});
route("POST", /^\/api\/auth\/verify$/, async (req, res, ip) => {
  if (limited(ip, "verify", 20)) return send(res, 429, { error: "slow down" });
  const b = await jsonBody(req); if (!b || !isAddr(b.address)) return send(res, 400, { error: "address and signature required" });
  const n = nonces.get(lc(b.address)); nonces.delete(lc(b.address));
  if (!n || n.exp < Date.now()) return send(res, 400, { error: "sign-in expired, try again" });
  let who = null; try { who = recoverPersonal(n.message, b.signature || ""); } catch {}
  if (who !== lc(b.address)) return send(res, 401, { error: "signature does not match the address" });
  const t = rid(24); db.sessions[sha(t)] = { owner: who, exp: Date.now() + 7 * 86_400_000 };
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
  send(res, 200, { address: s.owner, rules: s.u.rules, keys: s.u.keys.map(keyPub), held: s.u.held.filter((h) => Date.now() - h.at < 86_400_000).map(pub), activity: s.u.activity.slice(0, 100).map(pub), outflow24h: eth(spent24h(s.u)) });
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
route("POST", /^\/api\/app\/held\/([\w-]+)\/(release|reject)$/, owned(async (req, res, s, url, m) => {
  const h = s.u.held.find((x) => x.id === m[1]); if (!h) return send(res, 404, { error: "nothing held with that id (it may have expired)" });
  s.u.held = s.u.held.filter((x) => x !== h);
  const a = s.u.activity.find((x) => x.id === h.id);
  if (m[2] === "reject") { if (a) a.status = "rejected"; save(); return send(res, 200, { ok: true, status: "rejected" }); }
  try { const hash = await rpc("eth_sendRawTransaction", [h.raw]); if (a) { a.status = "released"; a.hash = hash || h.hash; } save(); send(res, 200, { ok: true, status: "released", hash: hash || h.hash }); }
  catch (e) { if (a) { a.status = "failed"; a.error = e.message; } save(); send(res, 200, { ok: false, status: "failed", error: e.message }); }
}));
