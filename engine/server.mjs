// Vigil engine: serves the site, proxies read-only RPC, runs the approval scan, and loads the firewall (firewall.mjs).
// No dependencies. Run: node engine/server.mjs   (PORT, RPC_URL, SITE_DIR env vars are optional)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 5970);
const HOST = process.env.HOST || "127.0.0.1";
const RPC_URL = process.env.RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const SITE = path.resolve(process.env.SITE_DIR || path.join(HERE, "..", "site"));
export const CHAIN_ID = 4663;

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml" };

// Read methods the public page may call through /rpc. Sends and signing go through the firewall routes, never here.
const READ_METHODS = new Set(["eth_blockNumber", "eth_getBlockByNumber", "eth_chainId", "eth_gasPrice", "eth_call", "eth_getCode", "eth_getBalance", "eth_getTransactionCount", "eth_feeHistory", "net_version"]);

/* ---------------- rpc ----------------
   Every chain read goes through one queue so the public RPC's rate limit is respected:
   at most RPC_CONC requests in flight, at most RPC_RPS started per second, and "low" work
   (the background indexer) only runs when nothing else is waiting. Rate-limit answers are retried. */
const RPC_CONC = +(process.env.RPC_CONC || 6);
const RPC_RPS = +(process.env.RPC_RPS || 12);
let rpcId = 0, inFlight = 0, lastStarts = [];
const qHigh = [], qLow = [];
// a rate-limit answer pauses background work for long, user-facing work only briefly
let pausedUntil = 0, pausedHighUntil = 0;
function pump() {
  // background ("low") work never takes the last two slots or the last third of the per-second budget,
  // so a firewall check or a scan does not queue behind the indexer
  while (inFlight < RPC_CONC && (qHigh.length || qLow.length)) {
    const now = Date.now();
    const pause = qHigh.length ? pausedHighUntil : pausedUntil;
    if (now < pause) { setTimeout(pump, pause - now); return; }
    lastStarts = lastStarts.filter((t) => now - t < 1000);
    if (lastStarts.length >= RPC_RPS) { setTimeout(pump, 1000 - (now - lastStarts[0]) + 5); return; }
    if (!qHigh.length && (inFlight >= RPC_CONC - 2 || lastStarts.length >= Math.floor(RPC_RPS * 2 / 3))) { setTimeout(pump, 120); return; }
    const job = qHigh.length ? qHigh.shift() : qLow.shift();
    lastStarts.push(now); inFlight++;
    job().finally(() => { inFlight--; pump(); });
  }
}
const isRateLimit = (e) => /rate limit|too many requests|429|fetch failed|timeout|aborted|ECONNRESET/i.test(e.message || "");
async function rpcOnce(method, params) {
  const r = await fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }), signal: AbortSignal.timeout(25000) });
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
export function rpc(method, params = [], prio = "high") {
  return new Promise((ok, bad) => {
    let tries = 0;
    const run = () => rpcOnce(method, params).then(ok, (e) => {
      if (isRateLimit(e) && tries++ < 6) {
        const wait = /reset in (\d+)/i.test(e.message) ? +RegExp.$1 * 1000 : 3000 * tries;
        pausedUntil = Math.max(pausedUntil, Date.now() + Math.min(wait, 20000));
        pausedHighUntil = Math.max(pausedHighUntil, Date.now() + Math.min(250 * tries, 1500));
        if (process.env.RPC_DEBUG) console.log("rpc backoff", method, prio, wait, e.message.slice(0, 80));
        (prio === "low" ? qLow : qHigh).unshift(run);
        pump();
      } else bad(e);
    });
    (prio === "low" ? qLow : qHigh).push(run);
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
const SCAN_BUDGET_MS = +(process.env.SCAN_BUDGET_MS || 25_000);
const idx = { lo: null, hi: null, owners: {}, tokens: {}, born: {} };
try { Object.assign(idx, JSON.parse(fs.readFileSync(IDX_FILE, "utf8"))); } catch {}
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
const isTooMany = (e) => /exceeds limit|too many|response size|query returned more/i.test(e.message);
// all Approval logs in [from, to], splitting the window whenever the RPC says it holds too many
async function logsRange(filter, from, to, prio) {
  for (let tries = 0; ; tries++) {
    try { return await rpc("eth_getLogs", [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }], prio); }
    catch (e) {
      if (isTooMany(e) && to > from) {
        const mid = Math.floor((from + to) / 2);
        return (await logsRange(filter, from, mid, prio)).concat(await logsRange(filter, mid + 1, to, prio));
      }
      if (tries > 4) throw e;
      await new Promise((r) => setTimeout(r, 800 * (tries + 1)));
    }
  }
}
const ALL_APPROVALS = { topics: [[T_APPROVAL, T_APPROVAL_ALL]] };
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
      idxSave();
    } catch (e) { console.error("indexer:", e.message); }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { try { idxDirty = true; idxSave(); } catch {} process.exit(0); });

// first block where a contract has code (binary search on historical state), cached
export async function bornAt(token, head) {
  if (idx.born[token] != null) return idx.born[token];
  let lo = 0, hi = head;
  try {
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const c = await rpc("eth_getCode", [token, hex(mid)]);
      if (c && c !== "0x") hi = mid; else lo = mid + 1;
    }
  } catch { lo = 0; }
  idx.born[token] = lo; idxDirty = true;
  return lo;
}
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
export async function tokenMeta(token) {
  if (metaCache.has(token)) return metaCache.get(token);
  let symbol = "", decimals = 18;
  try { symbol = decodeStr(await rpc("eth_call", [{ to: token, data: "0x95d89b41" }, "latest"])); } catch {}
  try { const d = await rpc("eth_call", [{ to: token, data: "0x313ce567" }, "latest"]); if (d && d !== "0x") decimals = Number(BigInt(d)); } catch {}
  const m = { symbol: symbol.replace(/[^\x20-\x7e]/g, "").slice(0, 16) || "?", decimals };
  metaCache.set(token, m);
  return m;
}
export async function kindOf(addr) {
  const code = await rpc("eth_getCode", [addr, "latest"]);
  if (!code || code === "0x") return "wallet";
  // EIP-7702 delegated EOAs carry 0xef0100 + address as code
  if (code.startsWith("0xef0100") && code.length === 48) return "wallet";
  return "contract";
}
export function fmtUnits(v, d) {
  const s = v.toString().padStart(d + 1, "0");
  const i = s.slice(0, s.length - d), f = s.slice(s.length - d).replace(/0+$/, "").slice(0, 4);
  return BigInt(i).toLocaleString("en-US") + (f ? "." + f : "");
}

export async function scanApprovals(owner) {
  owner = owner.toLowerCase();
  const hit = scanCache.get(owner);
  if (hit && Date.now() - hit.at < 60_000) return hit.res;
  const head = parseInt(await rpc("eth_blockNumber"), 16);
  const keys = new Set(idx.owners[owner] || []);
  // full history on the busiest tokens, as many as fit in the time budget (busiest first)
  const busy = Object.entries(idx.tokens).sort((a, b) => b[1] - a[1]).slice(0, TOP_TOKENS).map(([t]) => t.split(":"));
  const SPAN = 10_000_000, deadline = Date.now() + SCAN_BUDGET_MS;
  let tokensChecked = 0;
  for (const [token, type] of busy) {
    if (Date.now() > deadline) break;
    try {
      const born = await bornAt(token, head);
      const wins = [];
      for (let to = head; to >= born; to -= SPAN) wins.push([Math.max(born, to - SPAN + 1), to]);
      // one value per topic position: the RPC only allows the 10M-block span then
      const topic = type === "operator" ? T_APPROVAL_ALL : T_APPROVAL;
      await pool(wins, 6, async ([from, to]) => {
        for (const l of await logsRange({ address: token, topics: [topic, pad(owner)] }, from, to)) { const t = logType(l); if (t) keys.add(pairKey(l, t)); }
      });
      tokensChecked++;
    } catch (e) { console.error("scan", token, e.message); }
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
  const res = { owner, chainId: CHAIN_ID, head, recentFrom: st.indexedFrom, tokensChecked, approvals };
  scanCache.set(owner, { at: Date.now(), res });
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

route("POST", /^\/rpc$/, async (req, res, ip) => {
  if (limited(ip, "rpc", 600)) return send(res, 429, { error: "slow down" });
  let msg;
  try { msg = JSON.parse(await readBody(req, 64 * 1024)); } catch { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  if (Array.isArray(msg) || !READ_METHODS.has(msg.method)) return send(res, 200, { jsonrpc: "2.0", id: msg && msg.id, error: { code: -32601, message: "method not available on the public read proxy" } });
  try { send(res, 200, { jsonrpc: "2.0", id: msg.id, result: await rpc(msg.method, msg.params || []) }); }
  catch (e) { send(res, 200, { jsonrpc: "2.0", id: msg.id, error: { code: e.code || -32603, message: e.message } }); }
});

route("GET", /^\/api\/scan$/, async (req, res, ip, url) => {
  const a = url.searchParams.get("address") || "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return send(res, 400, { error: "address must be 0x followed by 40 hex characters" });
  if (limited(ip, "scan", 10)) return send(res, 429, { error: "Too many scans from this address. Try again in a minute." });
  try { send(res, 200, await scanApprovals(a)); }
  catch (e) { send(res, 502, { error: "Chain read failed: " + e.message }); }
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
