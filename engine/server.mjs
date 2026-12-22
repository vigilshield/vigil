// Vigil engine: serves the site, proxies read-only RPC, runs the approval scan, and loads the firewall (firewall.mjs).
// No dependencies. Run: node engine/server.mjs   (PORT, RPC_URL, SITE_DIR env vars are optional)
import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 5970);
const HOST = process.env.HOST || "127.0.0.1";
const RPC_URL = process.env.RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
// optional archive node (keeps old state): used only to date contracts, so the young-contract hold covers the whole
// window instead of the ~10 minutes of state the public RPC keeps. Everything else stays on RPC_URL.
const ARCHIVE_RPC_URL = process.env.ARCHIVE_RPC_URL || "";
const SITE = path.resolve(process.env.SITE_DIR || path.join(HERE, "..", "site"));
export const CHAIN_ID = 4663;

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml" };

// Read methods the public page may call through /rpc. Sends and signing go through the firewall routes, never here.
const READ_METHODS = new Set(["eth_blockNumber", "eth_getBlockByNumber", "eth_chainId", "eth_gasPrice", "eth_call", "eth_getCode", "eth_getBalance", "eth_getTransactionCount", "eth_feeHistory", "net_version"]);

/* ---------------- rpc ----------------
   Every chain read goes through one queue so the public RPC's rate limit is respected:
   at most RPC_CONC requests in flight, at most RPC_RPS started per second. Three lanes: "high" (firewall checks
   and sends), "mid" (public reads, the approval scan, the key proxy's pass-through reads) and "low" (the background
   indexer, which only runs when nothing else is waiting). Rate-limit answers are retried, except for sends. */
const RPC_CONC = +(process.env.RPC_CONC || 6);
const RPC_RPS = +(process.env.RPC_RPS || 12);
let rpcId = 0, inFlight = 0, lastStarts = [];
const qHigh = [], qMid = [], qLow = [];
const LANES = { high: qHigh, mid: qMid, low: qLow };
// the lane for every rpc() made inside fn (and anything it awaits), without threading a parameter through helpers
const lane = new AsyncLocalStorage();
export const withPrio = (prio, fn) => lane.run(prio, fn);
// Map with a size cap: the oldest entries go first
export function capSet(map, k, v, max) { if (map.has(k)) map.delete(k); map.set(k, v); while (map.size > max) map.delete(map.keys().next().value); return v; }
// a rate-limit answer pauses background work for long, user-facing work only briefly
let pausedUntil = 0, pausedHighUntil = 0;
function pump() {
  // background ("low") work never takes the last two slots or the last third of the per-second budget,
  // so a firewall check or a scan does not queue behind the indexer
  while (inFlight < RPC_CONC && (qHigh.length || qMid.length || qLow.length)) {
    const now = Date.now(), fg = qHigh.length || qMid.length;
    const pause = fg ? pausedHighUntil : pausedUntil;
    if (now < pause) { setTimeout(pump, pause - now); return; }
    lastStarts = lastStarts.filter((t) => now - t < 1000);
    if (lastStarts.length >= RPC_RPS) { setTimeout(pump, 1000 - (now - lastStarts[0]) + 5); return; }
    if (!fg && (inFlight >= RPC_CONC - 2 || lastStarts.length >= Math.floor(RPC_RPS * 2 / 3))) { setTimeout(pump, 120); return; }
    const job = qHigh.length ? qHigh.shift() : qMid.length ? qMid.shift() : qLow.shift();
    lastStarts.push(now); inFlight++;
    job().finally(() => { inFlight--; pump(); });
  }
}
const isRateLimit = (e) => /rate limit|too many requests|429|fetch failed|timeout|aborted|ECONNRESET/i.test(e.message || "");
async function rpcOnce(method, params, url = RPC_URL) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }), signal: AbortSignal.timeout(25000) });
  if (r.status === 429) throw new Error("Too Many Requests");
  const j = await r.json();
  if (j.error) { const e = new Error(j.error.message || "rpc error"); e.code = j.error.code; throw e; }
  return j.result;
}
// the head block, shared for a moment so a burst of checks does not ask for it again and again
let headMemo = { at: 0, p: null };
export function headHex() {
  if (!headMemo.p || Date.now() - headMemo.at > 1500) { headMemo = { at: Date.now(), p: rpc("eth_blockNumber") }; headMemo.p.catch(() => (headMemo.p = null)); }
  return headMemo.p;
}
// a send is retried only on a clear 429 (nothing was accepted); a timeout or a dropped connection may already have
// broadcast it, so that error goes back to the caller as is
const retryable = (method, e) => (method === "eth_sendRawTransaction" ? e.code == null && /rate limit|too many requests|429/i.test(e.message || "") : isRateLimit(e));
export function rpc(method, params = [], prio = lane.getStore() || "high") {
  if (!LANES[prio]) prio = "high";
  return new Promise((ok, bad) => {
    let tries = 0;
    const run = () => rpcOnce(method, params).then(ok, (e) => {
      if (retryable(method, e) && tries++ < 6) {
        const wait = /reset in (\d+)/i.test(e.message) ? +RegExp.$1 * 1000 : 3000 * tries;
        pausedUntil = Math.max(pausedUntil, Date.now() + Math.min(wait, 20000));
        pausedHighUntil = Math.max(pausedHighUntil, Date.now() + Math.min(250 * tries, 1500));
        if (process.env.RPC_DEBUG) console.log("rpc backoff", method, prio, wait, e.message.slice(0, 80));
        LANES[prio].unshift(run);
        pump();
      } else bad(e);
    });
    LANES[prio].push(run);
    pump();
  });
}

/* ---------------- approval scan ---------------- */
const T_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const T_APPROVAL_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const pad = (a) => "0x" + a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
const addrOf = (topic) => "0x" + topic.slice(26);
const hex = (n) => "0x" + n.toString(16);
const scanCache = new Map();
const metaCache = new Map();

/* The public RPC caps getLogs: topic-only queries cover at most 30k blocks and 10k logs, an address list 100k blocks,
   and a single address 10M blocks. So the scan has two halves:
   1. a rolling index of recent Approval logs (all tokens), which also tells us which tokens are busy;
   2. per scan, the full history of the owner on each busy token, one token at a time in 10M-block windows. */
const DATA = path.resolve(process.env.DATA_DIR || path.join(HERE, "data"));
const IDX_FILE = path.join(DATA, "approvals.json");
const RECENT = +(process.env.RECENT_BLOCKS || 500_000); // how far back the rolling index reaches
const TOP_TOKENS = +(process.env.SCAN_TOKENS || 20);
const SCAN_BUDGET_MS = +(process.env.SCAN_BUDGET_MS || 20_000);
const idx = { lo: null, hi: null, owners: {}, tokens: {}, born: {}, first: {} };
try { Object.assign(idx, JSON.parse(fs.readFileSync(IDX_FILE, "utf8"))); } catch {}
idx.first ||= {};
let idxDirty = false, idxTick = 0;
function idxSave() {
  if (!idxDirty) return;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(IDX_FILE + ".tmp", JSON.stringify(idx));
  fs.renameSync(IDX_FILE + ".tmp", IDX_FILE);
  idxDirty = false;
}
const logType = (l) => (l.topics.length !== 3 ? null : l.topics[0] === T_APPROVAL ? "erc20" : l.topics[0] === T_APPROVAL_ALL ? "operator" : null);
const pairKey = (l, type) => l.address.toLowerCase() + ":" + addrOf(l.topics[2]) + ":" + type;
function idxAdd(logs) {
  for (const l of logs) {
    const type = logType(l);
    if (!type) continue;
    const owner = addrOf(l.topics[1]), key = pairKey(l, type);
    const L = (idx.owners[owner] ||= []);
    if (!L.includes(key)) L.push(key);
    const t = l.address.toLowerCase() + ":" + type;
    idx.tokens[t] = (idx.tokens[t] || 0) + 1;
    idxDirty = true;
  }
}
// the window holds too much, or is too slow to search (old ranges answer "log query timed out"): split it.
// "Too Many Requests" is a rate limit, not a big window: splitting would only make more requests.
const isTooMany = (e) => !/too many requests/i.test(e.message) && /exceeds limit|too many|response size|query returned more|timed out/i.test(e.message);
const overBudget = (deadline) => { if (deadline && Date.now() > deadline) throw Object.assign(new Error("scan time budget used up"), { budget: true }); };
// all Approval logs in [from, to], splitting the window whenever the RPC says it holds too many;
// with a deadline, gives up (error.budget) once it has passed instead of retrying on
async function logsRange(filter, from, to, prio, deadline) {
  for (let tries = 0; ; tries++) {
    overBudget(deadline);
    try { return await rpc("eth_getLogs", [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }], prio); }
    catch (e) {
      if (isTooMany(e) && to > from) {
        const mid = Math.floor((from + to) / 2);
        return (await logsRange(filter, from, mid, prio, deadline)).concat(await logsRange(filter, mid + 1, to, prio, deadline));
      }
      if (tries > (deadline ? 1 : 4)) throw e;
      await new Promise((r) => setTimeout(r, 800 * (tries + 1)));
    }
  }
}
const ALL_APPROVALS = { topics: [[T_APPROVAL, T_APPROVAL_ALL]] };
/* Where a token's Approval history starts. The pruned public RPC cannot date a contract older than ~10 minutes, so a
   scan would otherwise search every 10M-block window back to block 0 for each busy token (about 15 windows, more when
   old windows time out and split) and run into the rate limit. Instead the indexer learns, once per busy token, the
   oldest 10M window that holds any Approval log of it; scans start there. Kept in approvals.json. */
const FIRST_SPAN = 10_000_000;
// true when [from, to] holds at least one log for the filter; a window too big or too slow to search is split
async function anyLogs(filter, from, to, prio) {
  try { const r = await rpc("eth_getLogs", [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }], prio); return r.length > 0; }
  catch (e) {
    if (/exceeds limit|query returned more|response size/i.test(e.message) && !/too many requests/i.test(e.message)) return true; // too many logs: certainly not empty
    if (isTooMany(e) && to > from) { const mid = Math.floor((from + to) / 2); return (await anyLogs(filter, from, mid, prio)) || anyLogs(filter, mid + 1, to, prio); }
    throw e;
  }
}
// key "token:type"; the RPC allows the 10M span only with one value per topic position, so one event type per query
async function learnFirst(key, head) {
  const [token, type] = key.split(":"), topics = [type === "operator" ? T_APPROVAL_ALL : T_APPROVAL];
  for (let from = 0; from <= head; from += FIRST_SPAN) {
    if (await anyLogs({ address: token, topics }, from, Math.min(head, from + FIRST_SPAN - 1), "low")) { idx.first[key] = from; idxDirty = true; return; }
  }
  idx.first[key] = Math.max(0, head - FIRST_SPAN); idxDirty = true; // no such log anywhere: only recent ones can exist
}
async function learnBusyTokens(head, max) {
  const busy = Object.entries(idx.tokens).sort((a, b) => b[1] - a[1]).slice(0, TOP_TOKENS).map(([k]) => k);
  let n = 0;
  for (const key of busy) {
    if (idx.first[key] != null) continue;
    try { await learnFirst(key, head); } catch (e) { console.error("first", key, e.message); return; }
    if (++n >= max) return;
  }
}
export const idxStatus = () => ({ indexedFrom: idx.lo, indexedTo: idx.hi, owners: Object.keys(idx.owners).length, tokens: Object.keys(idx.tokens).length });
async function indexer() {
  const W = 2000;
  for (;;) {
    try {
      const head = parseInt(await rpc("eth_blockNumber", [], "low"), 16);
      if (idx.hi == null) { idx.hi = head; idx.lo = head + 1; }
      while (idx.hi < head) {
        const to = Math.min(head, idx.hi + W);
        idxAdd(await logsRange(ALL_APPROVALS, idx.hi + 1, to, "low"));
        idx.hi = to; idxDirty = true;
      }
      const floor = Math.max(0, head - RECENT);
      if (idx.lo > floor) {
        const wins = [];
        for (let i = 0, top = idx.lo - 1; i < 2 && top >= floor; i++, top -= W) wins.push([Math.max(floor, top - W + 1), top]);
        (await Promise.all(wins.map(([a, b]) => logsRange(ALL_APPROVALS, a, b, "low")))).forEach(idxAdd);
        idx.lo = wins[wins.length - 1][0]; idxDirty = true;
        if (++idxTick % 25 === 0) idxSave();
        continue;
      }
      await learnBusyTokens(head, 2);
      idxSave();
    } catch (e) { console.error("indexer:", e.message); }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
// other modules (the firewall store) register a synchronous flush here; it runs before the process exits
const exitHooks = [];
export const onExit = (fn) => exitHooks.push(fn);

/* ---------------- public stats ----------------
   Aggregate counters only, for the live numbers on the site: no addresses are stored. A scanned wallet is kept as a
   short salted hash, so the count is of distinct wallets and its latest scan result replaces the previous one. */
const STATS_FILE = path.join(DATA, "stats.json");
const stats = (() => {
  try { const j = JSON.parse(fs.readFileSync(STATS_FILE, "utf8")); if (j && typeof j === "object" && j.v === 1) return j; } catch {}
  return { v: 1, since: Date.now(), salt: crypto.randomBytes(16).toString("hex"), scans: 0, wallets: {}, checks: { allow: 0, review: 0, block: 0 }, sent: 0, held: 0, blocked: 0 };
})();
let statsT = null;
function statsSave() { if (!statsT) statsT = setTimeout(() => { statsT = null; try { fs.writeFileSync(STATS_FILE + ".tmp", JSON.stringify(stats)); fs.renameSync(STATS_FILE + ".tmp", STATS_FILE); } catch (e) { console.error("stats save", e.message); } }, 2000); }
onExit(() => { if (statsT) { clearTimeout(statsT); statsT = null; try { fs.writeFileSync(STATS_FILE, JSON.stringify(stats)); } catch {} } });
const WALLETS_MAX = 200_000;
export function statScan(owner, approvals) {
  const h = crypto.createHash("sha256").update(stats.salt + owner.toLowerCase()).digest("hex").slice(0, 16);
  const risky = approvals.filter((x) => x.unlimited || x.spenderKind === "wallet").length;
  if (!(h in stats.wallets)) { const ks = Object.keys(stats.wallets); if (ks.length >= WALLETS_MAX) delete stats.wallets[ks[0]]; }
  stats.wallets[h] = [approvals.length, risky]; stats.scans++; statsSave();
}
/** one firewall event: status is sent | failed | held | blocked | checked */
export function statEvent(verdict, status) {
  if (verdict in stats.checks) stats.checks[verdict]++;
  if (status === "sent") stats.sent++; else if (status === "held") stats.held++; else if (status === "blocked") stats.blocked++;
  statsSave();
}
export function publicStats() {
  let open = 0, risky = 0, riskyWallets = 0;
  for (const [n, r] of Object.values(stats.wallets)) { open += n; risky += r; if (r) riskyWallets++; }
  const st = idxStatus();
  return { since: new Date(stats.since).toISOString(), walletsScanned: Object.keys(stats.wallets).length, scans: stats.scans,
    approvalsFound: open, riskyApprovalsFound: risky, walletsWithRisk: riskyWallets,
    checks: { ...stats.checks, total: stats.checks.allow + stats.checks.review + stats.checks.block }, sent: stats.sent, held: stats.held, blocked: stats.blocked,
    index: { wallets: st.owners, tokens: st.tokens, fromBlock: st.indexedFrom, toBlock: st.indexedTo } };
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { for (const fn of exitHooks) { try { fn(); } catch (e) { console.error("exit hook", e.message); } } try { idxDirty = true; idxSave(); } catch {} process.exit(0); });

// first block where a contract has code (binary search on historical state), cached. A failed read throws and caches
// nothing: guessing "block 0" would make a brand-new contract look ancient.
// The public Robinhood RPC keeps state for only the last few thousand blocks (about ten minutes) and answers older
// reads with "historical state ... is not available". Such a block is treated as "before the retained window": the
// search narrows to the window, and a contract that already has code at the window's oldest block is reported as a
// lower bound (min: true), i.e. "older than the history this RPC keeps". An archive RPC (RPC_URL) gives exact ages.
const BORN_MAX = 50_000, PRUNED = /historical state|not available|missing trie node|pruned|header not found/i;
// eth_getCode at a block: on the archive node when one is set (falls back to RPC_URL if it fails)
async function codeAt(addr, block) {
  if (ARCHIVE_RPC_URL) { try { return await rpcOnce("eth_getCode", [addr, hex(block)], ARCHIVE_RPC_URL); } catch (e) { if (!archiveWarned) { archiveWarned = true; console.error("archive rpc failed, using RPC_URL:", e.message); } } }
  return rpc("eth_getCode", [addr, hex(block)]);
}
let archiveWarned = false;
let prunedBelow = 0; // every block under this one is known to be outside the retained state (pruned stays pruned)
export async function bornInfo(token, head) {
  if (idx.born[token] != null) return { block: idx.born[token], min: false };
  let lo = 0, hi = head, floor = 0, bornAfterProbe = false;
  // fast path: one read at the oldest block known to still have state settles every contract older than that
  if (prunedBelow > 0 && prunedBelow < head) {
    const at = prunedBelow + 64; // a little margin: the window keeps moving forward
    try { const c = await codeAt(token, at); if (c && c !== "0x") return { block: at, min: true }; lo = at + 1; bornAfterProbe = true; }
    catch (e) { if (!PRUNED.test(e.message || "")) throw e; prunedBelow = at + 1; lo = floor = at + 1; }
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    let c;
    if (mid < prunedBelow) { lo = floor = mid + 1; continue; }
    try { c = await codeAt(token, mid); }
    catch (e) { if (PRUNED.test(e.message || "")) { lo = floor = mid + 1; prunedBelow = Math.max(prunedBelow, lo); continue; } throw e; }
    if (c && c !== "0x") hi = mid; else lo = mid + 1;
  }
  if (lo >= head) return { block: lo, min: false }; // no code at the head yet: do not cache
  if (floor > 0 && lo === floor && !bornAfterProbe) return { block: lo, min: true }; // older than the retained state: a lower bound, not cached
  const ks = Object.keys(idx.born); if (ks.length >= BORN_MAX) for (const k of ks.slice(0, ks.length - BORN_MAX + 1)) delete idx.born[k];
  idx.born[token] = lo; idxDirty = true;
  return { block: lo, min: false };
}
/** Where an approval scan may start: the exact deploy block, or 0 when the contract predates the retained state. */
export async function bornAt(token, head) { const b = await bornInfo(token, head); return b.min ? 0 : b.block; }
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

async function callU(to, data) {
  try { const r = await rpc("eth_call", [{ to, data }, "latest"]); return r && r !== "0x" ? BigInt(r.slice(0, 66)) : 0n; } catch { return 0n; }
}
function decodeStr(r) {
  if (!r || r === "0x") return "";
  try {
    const b = Buffer.from(r.slice(2), "hex");
    if (b.length === 32) return b.toString("utf8").replace(/\0+$/, "");
    const len = Number(BigInt("0x" + b.subarray(32, 64).toString("hex")));
    return b.subarray(64, 64 + len).toString("utf8");
  } catch { return ""; }
}
// decimals() comes from any contract: anything outside 0..36 is treated as 18 (a huge value would make fmtUnits
// build a giant string and stall the process)
export const safeDecimals = (d) => (Number.isInteger(d) && d >= 0 && d <= 36 ? d : 18);
export async function tokenMeta(token) {
  if (metaCache.has(token)) return metaCache.get(token);
  let symbol = "", decimals = 18;
  try { symbol = decodeStr(await rpc("eth_call", [{ to: token, data: "0x95d89b41" }, "latest"])); } catch {}
  try { const d = await rpc("eth_call", [{ to: token, data: "0x313ce567" }, "latest"]); if (d && d !== "0x") decimals = safeDecimals(Number(BigInt(d.slice(0, 66)))); } catch {}
  const m = { symbol: symbol.replace(/[^\x20-\x7e]/g, "").slice(0, 16) || "?", decimals };
  return capSet(metaCache, token, m, 20_000);
}
// "wallet" (no code), "delegated" (an EIP-7702 EOA: 0xef0100 + address) or "contract". Throws if the read fails.
export async function codeKind(addr) {
  const code = await rpc("eth_getCode", [addr, "latest"]);
  if (!code || code === "0x") return "wallet";
  if (code.startsWith("0xef0100") && code.length === 48) return "delegated";
  return "contract";
}
// for display and spender checks a delegated EOA is still a wallet: whoever holds its key can move what it is approved
export async function kindOf(addr) { const k = await codeKind(addr); return k === "delegated" ? "wallet" : k; }
export function fmtUnits(v, d) {
  d = safeDecimals(d);
  const s = v.toString().padStart(d + 1, "0");
  // keep 4 places first, then trim: trimming the whole fraction with /0+$/ backtracks quadratically
  const i = s.slice(0, s.length - d), f = s.slice(s.length - d, s.length - d + 4).replace(/0+$/, "");
  return BigInt(i).toLocaleString("en-US") + (f ? "." + f : "");
}

export async function scanApprovals(owner) {
  owner = owner.toLowerCase();
  const hit = scanCache.get(owner);
  if (hit && Date.now() - hit.at < 60_000) return hit.res;
  const head = parseInt(await headHex(), 16);
  const keys = new Set(idx.owners[owner] || []);
  // full history on the busiest tokens, as many as fit in the time budget (busiest first)
  const busy = Object.entries(idx.tokens).sort((a, b) => b[1] - a[1]).slice(0, TOP_TOKENS).map(([t]) => t.split(":"));
  const SPAN = 10_000_000, deadline = Date.now() + SCAN_BUDGET_MS;
  let tokensChecked = 0, partial = false;
  for (const [token, type] of busy) {
    if (Date.now() > deadline) { partial = true; break; }
    try {
      // start where the token's Approval history starts (learned by the indexer), else where its code appeared
      const born = idx.first[token + ":" + type] ?? await bornAt(token, head);
      const wins = [];
      for (let to = head; to >= born; to -= SPAN) wins.push([Math.max(born, to - SPAN + 1), to]);
      // one value per topic position: the RPC only allows the 10M-block span then
      const topic = type === "operator" ? T_APPROVAL_ALL : T_APPROVAL;
      await pool(wins, 6, async ([from, to]) => {
        for (const l of await logsRange({ address: token, topics: [topic, pad(owner)] }, from, to, undefined, deadline)) { const t = logType(l); if (t) keys.add(pairKey(l, t)); }
      });
      tokensChecked++;
    } catch (e) { if (e.budget) { partial = true; break; } console.error("scan", token, e.message); }
  }
  const approvals = [];
  const list = [...keys];
  for (let i = 0; i < list.length; i += 8) {
    await Promise.all(list.slice(i, i + 8).map(async (k) => {
      const [token, spender, type] = k.split(":");
      const o = owner.slice(2).padStart(64, "0"), s = spender.slice(2).padStart(64, "0");
      const p = { token, spender, type };
      if (type === "erc20") {
        const v = await callU(token, "0xdd62ed3e" + o + s);
        if (v === 0n) return;
        const m = await tokenMeta(token);
        const unlimited = v >= 1n << 128n;
        approvals.push({ ...p, symbol: m.symbol, allowance: v.toString(), unlimited, amount: unlimited ? "unlimited" : fmtUnits(v, m.decimals) + " " + m.symbol, spenderKind: await kindOf(spender) });
      } else {
        const v = await callU(token, "0xe985e9c5" + o + s);
        if (v === 0n) return;
        const m = await tokenMeta(token);
        approvals.push({ ...p, symbol: m.symbol, allowance: "all", unlimited: true, amount: "all items", spenderKind: await kindOf(spender) });
      }
    }));
  }
  approvals.sort((a, b) => (b.unlimited - a.unlimited) || ((a.spenderKind === "wallet" ? 0 : 1) - (b.spenderKind === "wallet" ? 0 : 1)));
  const st = idxStatus();
  const res = { owner, chainId: CHAIN_ID, head, recentFrom: st.indexedFrom, tokensChecked, partial, approvals };
  capSet(scanCache, owner, { at: Date.now(), res }, 2_000);
  return res;
}

/* ---------------- http ---------------- */
export function send(res, code, body, headers) {
  const isStr = typeof body === "string" || Buffer.isBuffer(body);
  res.writeHead(code, Object.assign({ "content-type": isStr ? "text/plain; charset=utf-8" : "application/json", "x-content-type-options": "nosniff" }, headers));
  res.end(isStr ? body : JSON.stringify(body));
}
export function readBody(req, max = 1 << 20) {
  return new Promise((ok, bad) => {
    let n = 0; const parts = [];
    req.on("data", (c) => { n += c.length; if (n > max) { bad(new Error("body too large")); req.destroy(); } else parts.push(c); });
    req.on("end", () => ok(Buffer.concat(parts).toString("utf8")));
    req.on("error", bad);
  });
}
// tiny per-IP rate limit
const hits = new Map();
export function limited(ip, key, perMin) {
  const k = ip + key, now = Date.now();
  const h = hits.get(k) || { n: 0, t: now };
  if (now - h.t > 60_000) { h.n = 0; h.t = now; }
  h.n++; hits.set(k, h);
  return h.n > perMin;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.t > 120_000) hits.delete(k); }, 60_000).unref();

const routes = [];
export const route = (method, re, fn) => routes.push({ method, re, fn });

// identical public reads within a second share one upstream call (every open page polls the head)
const readMemo = new Map();
route("POST", /^\/rpc$/, async (req, res, ip) => {
  if (limited(ip, "rpc", 150)) return send(res, 429, { error: "slow down" });
  let msg;
  try { msg = JSON.parse(await readBody(req, 16 * 1024)); } catch { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || !READ_METHODS.has(msg.method)) return send(res, 200, { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32601, message: "method not available on the public read proxy" } });
  const params = Array.isArray(msg.params) ? msg.params : [], mk = msg.method + JSON.stringify(params);
  let hit = readMemo.get(mk);
  if (!hit || Date.now() - hit.at > 1000) { hit = capSet(readMemo, mk, { at: Date.now(), p: withPrio("mid", () => rpc(msg.method, params)) }, 500); hit.p.catch(() => readMemo.delete(mk)); }
  try { send(res, 200, { jsonrpc: "2.0", id: msg.id, result: await hit.p }); }
  catch (e) { send(res, 200, { jsonrpc: "2.0", id: msg.id, error: { code: e.code || -32603, message: e.message } }); }
});

route("GET", /^\/api\/scan$/, async (req, res, ip, url) => {
  const a = url.searchParams.get("address") || "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return send(res, 400, { error: "address must be 0x followed by 40 hex characters" });
  if (limited(ip, "scan", 10)) return send(res, 429, { error: "Too many scans from this address. Try again in a minute." });
  try { const r = await withPrio("mid", () => scanApprovals(a)); statScan(a, r.approvals || []); send(res, 200, r); }
  catch (e) { send(res, 502, { error: "Chain read failed: " + e.message }); }
});

let statsMemo = { at: 0, v: null };
route("GET", /^\/api\/stats$/, async (req, res) => {
  if (Date.now() - statsMemo.at > 15_000) statsMemo = { at: Date.now(), v: publicStats() };
  send(res, 200, statsMemo.v, { "cache-control": "public, max-age=15" });
});

route("GET", /^\/api\/health$/, async (req, res) => {
  try { send(res, 200, { ok: true, chainId: CHAIN_ID, head: parseInt(await rpc("eth_blockNumber"), 16), index: idxStatus() }); }
  catch (e) { send(res, 503, { ok: false, error: e.message }); }
});

function serveStatic(req, res, url) {
  let p; try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, "bad request"); }
  if (p === "/app" || p.startsWith("/app/")) p = "/app.html";
  if (p.endsWith("/")) p += "index.html";
  const file = path.resolve(SITE, "." + p);
  if (!file.startsWith(SITE + path.sep) && file !== SITE) return send(res, 403, "forbidden");
  const tryFiles = [file, file + ".html"];
  for (const f of tryFiles) {
    try {
      const st = fs.statSync(f);
      if (!st.isFile()) continue;
      const ext = path.extname(f).toLowerCase();
      res.writeHead(200, { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": ext === ".woff2" ? "public, max-age=86400" : "no-cache", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin" });
      if (req.method === "HEAD") return res.end();
      return fs.createReadStream(f).pipe(res);
    } catch {}
  }
  send(res, 404, "not found");
}

export function start() {
  process.on("uncaughtException", (e) => console.error("uncaught", e));
  process.on("unhandledRejection", (e) => console.error("unhandled", e));
  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url.replace(/^\/+/, "/"), "http://x"); } catch { return send(res, 400, "bad request"); }
    const ip = (req.headers["x-real-ip"] || req.socket.remoteAddress || "").toString();
    for (const r of routes) {
      if (r.method === req.method && r.re.test(url.pathname)) {
        try { return await r.fn(req, res, ip, url, url.pathname.match(r.re)); }
        catch (e) { console.error(e); return send(res, 500, { error: "internal error" }); }
      }
    }
    if (req.method === "GET" || req.method === "HEAD") return serveStatic(req, res, url);
    send(res, 405, "method not allowed");
  });
  if (process.env.NO_INDEX !== "1") indexer();
  // the firewall (keys, rules, REST, RPC proxy, MCP, app API) registers its routes before the server listens
  import("./firewall.mjs").then(() => server.listen(PORT, HOST, () => console.log(`vigil engine on http://${HOST}:${PORT}  (rpc ${RPC_URL}, site ${SITE})`)), (e) => { console.error("firewall failed to load", e); process.exit(1); });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
