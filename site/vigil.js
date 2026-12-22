// Vigil landing page interactions.
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const fmt = (n) => n.toLocaleString("en-US");
  // escape anything that did not come from this file (chain data, API answers, error text) before it touches innerHTML
  const escH = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // make a clickable non-button element reachable and usable from the keyboard
  const kb = (el, label) => { el.setAttribute("role", "button"); el.tabIndex = 0; if (label) el.setAttribute("aria-label", label); el.addEventListener("keydown", (e) => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); el.click(); } }); };

  /* ---------------- icons ---------------- */
  const IC = {
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    ext: '<path d="M7 17L17 7M8 7h9v9"/>',
    x: '<path d="M4 4l16 16M20 4L4 20"/>',
    xl: '<path fill="currentColor" stroke="none" d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"/>',
    x2: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
    chart: '<path d="M4 4v16h16"/><path d="M8 15l4-4 3 3 5-6"/>',
    bot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13.5h.01M14.5 13.5h.01"/>',
    spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    gauge: '<path d="M3.3 17a9 9 0 1 1 17.4 0"/><path d="M12 14l4-4"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L20 3M16 7l3 3"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/>',
    book: '<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM8 7h7"/>',
    decode: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    scale: '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17h.01"/>',
    hold: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
    cv: '<path d="M6 9l6 6 6-6"/>',
    gh: '<path fill="currentColor" stroke="none" d="M12 1C5.9 1 1 5.9 1 12c0 4.9 3.2 9 7.5 10.5.6.1.8-.2.8-.5v-2c-3.1.7-3.7-1.3-3.7-1.3-.5-1.3-1.2-1.6-1.2-1.6-1-.7.1-.7.1-.7 1.1.1 1.7 1.1 1.7 1.1 1 1.7 2.6 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.5-.3-5.1-1.2-5.1-5.4 0-1.2.4-2.2 1.1-3-.1-.3-.5-1.4.1-2.9 0 0 .9-.3 3 1.1a10.3 10.3 0 0 1 5.5 0c2.1-1.4 3-1.1 3-1.1.6 1.5.2 2.6.1 2.9.7.8 1.1 1.8 1.1 3 0 4.2-2.6 5.1-5.1 5.4.4.3.8 1 .8 2v3c0 .3.2.6.8.5C19.8 21 23 16.9 23 12 23 5.9 18.1 1 12 1z"/>',
  };
  const icon = (n, s) => `<svg width="${s || 16}" height="${s || 16}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[n] || ""}</svg>`;
  const paintIcons = (root) => $$("i[data-ic]", root).forEach((i) => { i.outerHTML = icon(i.dataset.ic, i.dataset.s); });
  paintIcons();

  /* ---------------- nav ---------------- */
  const nav = $("#nav");
  addEventListener("scroll", () => nav.classList.toggle("stuck", scrollY > 40), { passive: true });
  $("#burger").onclick = () => { const o = $("#mnav").classList.toggle("open"); $("#burger").setAttribute("aria-expanded", o); };
  $$("#mnav a").forEach((a) => (a.onclick = () => { $("#mnav").classList.remove("open"); $("#burger").setAttribute("aria-expanded", "false"); }));

  /* ---------------- reveal ---------------- */
  $$(".reveal").forEach((h) => {
    const wrapWords = (node) => {
      Array.from(node.childNodes).forEach((c) => {
        if (c.nodeType === 3) {
          const frag = document.createDocumentFragment();
          c.textContent.split(/(\s+)/).forEach((t) => {
            if (!t) return;
            if (/^\s+$/.test(t)) frag.appendChild(document.createTextNode(t));
            else { const s = document.createElement("span"); s.className = "w"; s.textContent = t; frag.appendChild(s); }
          });
          c.replaceWith(frag);
        } else if (c.nodeType === 1) wrapWords(c);
      });
    };
    wrapWords(h);
    $$(".w", h).forEach((w, i) => (w.style.transitionDelay = i * 70 + "ms"));
  });
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.2, rootMargin: "0px 0px -60px 0px" });
  $$(".reveal,.fade").forEach((e) => io.observe(e));
  const onView = (el, fn, th) => { const o = new IntersectionObserver((es) => es.forEach((e) => fn(e.isIntersecting)), { threshold: th || 0.25 }); o.observe(el); };

  /* ---------------- counters ---------------- */
  $$("[data-count]").forEach((el) => {
    const to = +el.dataset.count;
    onView(el, (v) => {
      if (!v || el.__done) return; el.__done = 1;
      const t0 = performance.now();
      const st = (t) => { const k = Math.min(1, (t - t0) / 1200); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(st); };
      requestAnimationFrame(st);
    });
  });

  /* ---------------- venues marquee ---------------- */
  const cube = (c) => { const P = ISO.PAL[c]; return `<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5-8 4.5-8-4.5z" fill="${P[0]}"/><path d="M4 7.5l8 4.5v9l-8-4.5z" fill="${P[1]}"/><path d="M20 7.5l-8 4.5v9l8-4.5z" fill="${P[2]}"/></svg>`; };
  const V1 = [["AMM pools", "dex", "white"], ["Concentrated liquidity", "pool", "black"], ["Order books", "clob", "mint"], ["RFQ makers", "rfq", "white"], ["Perpetuals", "dex", "sand"], ["Bridges", "infra", "green"], ["Price oracles", "data", "mint"]];
  const V2 = [["Claude", "agent", "sand"], ["Cursor", "agent", "black"], ["Python bots", "agent", "white"], ["Telegram alerts", "soon", "green"], ["Hardware wallets", "wallet", "white"], ["Smart accounts", "wallet", "green"], ["Explorers", "data", "mint"]];
  const chips = (L) => L.map(([n, t, c]) => `<div class="vchip">${cube(c)}${n}<em>${t}</em></div>`).join("");
  $("#mq1").innerHTML = chips(V1).repeat(4);
  $("#mq2").innerHTML = chips(V2).repeat(4);

  /* ---------------- hero scene ---------------- */
  const S = ISO.Scene;
  const hero = new S($("#isoHero"), { u: 34 });
  hero.floor(0, 0, 10, 10);
  const F = {
    agent: [[1.65, 2.35, 0.02], [1.65, 3.3], [5.1, 3.3], [5.1, 4.2]],
    dex: [[6, 4.7], [7.3, 4.7], [7.3, 2.7], [8, 2.7]],
    pool: [[6, 5.7], [7, 5.7], [7, 6.55], [7.8, 6.55]],
    chain: [[5.4, 6], [5.4, 8]],
    wallet: [[1.8, 5.45], [4.2, 5.45]],
    drain: [[2.65, 7.6], [2.65, 5.95], [4.2, 5.95]],
  };
  for (const k in F) hero.flow(F[k], k === "drain" ? { color: "#b3264a" } : { color: k === "agent" || k === "dex" ? "#c2501f" : "#3d2a24" });
  hero.box({ x: 3.6, y: 0.4, w: 1.3, d: 1.1, h: 1.6, c: "white", slots: ["", "", ""] });
  hero.box({ x: 3.6, y: 0.4, z: 1.6, w: 1.3, d: 1.1, h: 0.9, c: "white", slots: ["", ""] });
  hero.box({ x: 1, y: 1, w: 1.3, d: 1.3, h: 1.6, c: "green", label: "agent", slots: ["MCP", "BOT"] });
  hero.box({ x: 8, y: 2.2, w: 1, d: 1, h: 2.1, c: "mint", label: "dex", slots: ["AMM", "CLOB", "RFQ"] });
  hero.box({ x: 4.2, y: 4.2, w: 1.8, d: 1.8, h: 1.15, c: "black", label: "vigil", labelColor: "#ffc247", slots: ["SIM", "RULES"], top: "shield" });
  hero.box({ x: 7.8, y: 6, w: 1.1, d: 1.1, h: 1.1, c: "white", label: "pools", slots: ["LP", "LP"] });
  hero.box({ x: 0.8, y: 5, w: 1, d: 0.9, h: 0.6, c: "sand", label: "wallet" });
  hero.box({ x: 2.2, y: 7.6, w: 0.9, d: 0.9, h: 0.6, c: "red", label: "drain", labelColor: "#fff", x2: false });
  hero.box({ x: 4.6, y: 8, w: 1.5, d: 1.4, h: 1.3, c: "white", label: "chain", slots: ["RH", "L2", "RPC"], top: "fan" });
  hero.finish(10);
  const hp = { pass: 0, block: 0, kept: 0, busy: false, touched: false };
  const toast = (el, ms) => { el.classList.remove("hide"); clearTimeout(el.__t); el.__t = setTimeout(() => el.classList.add("hide"), ms || 2400); };
  async function heroSwap() {
    if (hp.busy) return; hp.busy = true;
    const c = hero.chip(1.65, 2.35, 0.05, "green");
    await hero.move(c, F.agent.map((p) => [p[0], p[1], 0.05]), 1100);
    hero.burst(5.1, 5.1, 1.2, "#ffc247");
    await sleep(250);
    await hero.move(c, [[5.1, 4.2, 0.05], [6, 4.7, 0.05]].concat(F.dex.slice(1).map((p) => [p[0], p[1], 0.05])), 1000);
    c.remove();
    hp.pass++; $("#cPass").textContent = hp.pass;
    toast($("#tOk"));
    hp.busy = false;
  }
  async function heroDrain() {
    if (hp.busy) return; hp.busy = true;
    const c = hero.chip(2.65, 7.6, 0.05, "red");
    await hero.move(c, F.drain.map((p) => [p[0], p[1], 0.05]), 1200);
    hero.burst(4.2, 5.95, 0.3);
    c.remove();
    const saved = Math.round(rnd(800, 9400));
    hp.block++; hp.kept += saved;
    $("#cBlock").textContent = hp.block; $("#cKept").textContent = "$" + fmt(hp.kept);
    $("#tBad small").textContent = "approve(MAX) · kept $" + fmt(saved);
    toast($("#tBad"));
    hp.busy = false;
  }
  $("#hSwap").onclick = () => { hp.touched = true; heroSwap(); };
  $("#hDrain").onclick = () => { hp.touched = true; heroDrain(); };
  let heroVis = false;
  onView($("#heroArt"), (v) => (heroVis = v), 0.3);
  (async function loop() { let i = 0; await sleep(900); for (;;) { if (heroVis && !hp.touched) (i++ % 2 ? heroDrain : heroSwap)(); await sleep(3600); } })();

  /* ---------------- approval scan ---------------- */
  const RH = { chainId: "0x1237", chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robinhoodchain.blockscout.com"] };
  const isHexAddr = (v) => /^0x[0-9a-fA-F]{40}$/.test(String(v || ""));
  let scanOwner = "", scanList = [];
  $("#ckForm").onsubmit = async (e) => {
    e.preventDefault();
    const a = $("#ckAddr").value.trim();
    const out = $("#ckOut");
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) { out.innerHTML = `<div class="ckr"><div class="msg">That does not look like an address. Paste a full 0x… address (42 characters).</div></div>`; return; }
    out.innerHTML = `<div class="ckr"><div class="msg"><span class="spin"></span>&nbsp; Reading every Approval event for ${a.slice(0, 6)}…${a.slice(-4)} on Robinhood Chain. This can take up to half a minute.</div></div>`;
    try {
      const r = await fetch("/api/scan?address=" + encodeURIComponent(a));
      const j = await r.json().catch(() => ({ error: r.status === 504 || r.status === 502 ? "The scan took too long and timed out. Try again in a minute; results are cached once it finishes." : "Unexpected answer from the scan (" + r.status + ")." }));
      if (!r.ok || j.error) throw new Error(j.error || "scan failed (" + r.status + ")");
      const L = (j.approvals || []).filter((x) => isHexAddr(x.token) && isHexAddr(x.spender));
      scanOwner = a.toLowerCase(); scanList = L;
      const risky = L.filter((x) => x.unlimited || x.spenderKind === "wallet").length;
      // token symbols come from the token contract itself: attacker-controlled, so strip markup characters and escape
      const sym = (v) => escH(String(v || "").replace(/[<>"'&]/g, "").trim() || "token");
      const sh = (v) => { v = String(v || ""); return escH(v.slice(0, 8) + "…" + v.slice(-4)); };
      const rows = L.map((x, i) => `<div class="row" data-i="${i}"><div><b>${sym(x.symbol)}</b><div class="m">${sh(x.token)}</div></div><div class="m">spender ${sh(x.spender)} · ${escH(x.spenderKind)}</div><div class="acts">${x.unlimited ? '<span class="badge b-red">Unlimited</span>' : x.spenderKind === "wallet" ? '<span class="badge b-red">To a wallet</span>' : '<span class="badge b-mute">' + escH(String(x.amount || "").replace(/[<>"'&]/g, "")) + "</span>"}<button class="rvk" type="button" data-i="${i}">Revoke</button></div></div>`).join("");
      const text = risky
        ? `I just scanned my wallet with @VigilOnRH: ${L.length} open approval${L.length === 1 ? "" : "s"}, ${risky} of them risky.\n\nApprovals never expire on their own. Check yours on Robinhood Chain, free:`
        : L.length ? `I just scanned my wallet with @VigilOnRH: ${L.length} open approval${L.length === 1 ? "" : "s"}, none risky.\n\nApprovals never expire on their own. Check yours on Robinhood Chain, free:`
        : `My wallet is clean: 0 open approvals on Robinhood Chain, checked with @VigilOnRH.\n\nApprovals never expire on their own. Check yours, free:`;
      const share = "https://x.com/intent/post?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent("https://vigilshield.xyz/#scan");
      out.innerHTML = `<div class="ckr"><div class="hd"><span><b>${L.length}</b> open approval${L.length === 1 ? "" : "s"}${risky ? ` · <span class="red">${risky} risky</span>` : ""}</span><span class="label">${+j.tokensChecked || 0} busiest tokens, full history · every token, last ${fmt(Math.max(0, (+j.head || 0) - (+j.recentFrom || +j.head || 0)))} blocks</span></div>${rows || '<div class="msg">No open approvals. Nothing can spend this wallet\'s tokens right now.</div>'}${L.length ? '<div class="note" id="rvNote">Revoke sends one transaction from the wallet that gave the approval (a small gas fee). Vigil never sees your key.</div>' : ""}<div class="share"><span>Share the result, not the address.</span><a class="btn btn-soft btn-sm" href="${share}" target="_blank" rel="noopener"><i data-ic="xl" data-s="13"></i>Share on X</a></div></div>`;
      paintIcons(out);
      loadStats();
    } catch (err) {
      out.innerHTML = `<div class="ckr"><div class="msg">The scan could not finish. ${escH(err && err.message ? err.message : "Network error.")}</div></div>`;
    }
  };
  // revoke: approve(spender, 0) for an ERC-20, setApprovalForAll(operator, false) for an NFT collection
  $("#ckOut").addEventListener("click", async (ev) => {
    const btn = ev.target.closest(".rvk"); if (!btn) return;
    const x = scanList[+btn.dataset.i]; const note = $("#rvNote");
    const say = (m) => { if (note) note.innerHTML = m; };
    if (!x) return;
    const eth = window.ethereum;
    if (!eth || !eth.request) { say("No wallet found in this browser. Open vigilshield.xyz in your wallet's browser (MetaMask, Rabby, Coinbase Wallet) to revoke."); return; }
    btn.disabled = true; const label = btn.textContent; btn.textContent = "Check wallet…";
    try {
      const accs = await eth.request({ method: "eth_requestAccounts" });
      const from = String((accs || [])[0] || "").toLowerCase();
      if (from !== scanOwner) throw new Error(`Your wallet is connected as ${from.slice(0, 6)}…${from.slice(-4)}. Only ${scanOwner.slice(0, 6)}…${scanOwner.slice(-4)} can revoke its own approvals: switch to that account and try again.`);
      if (String(await eth.request({ method: "eth_chainId" })).toLowerCase() !== RH.chainId) {
        try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: RH.chainId }] }); }
        catch (e) { if (e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(e.message || ""))) await eth.request({ method: "wallet_addEthereumChain", params: [RH] }); else throw e; }
      }
      const pad = (v) => v.toLowerCase().replace(/^0x/, "").padStart(64, "0");
      const data = (x.type === "erc20" ? "0x095ea7b3" : "0xa22cb465") + pad(x.spender) + "0".repeat(64);
      btn.textContent = "Confirm in wallet…";
      const hash = await eth.request({ method: "eth_sendTransaction", params: [{ from, to: x.token, data }] });
      if (!/^0x[0-9a-fA-F]{64}$/.test(String(hash))) throw new Error("The wallet did not return a transaction hash.");
      btn.textContent = "Revoked"; btn.closest(".row").classList.add("rv");
      say(`Revoke sent: <a href="https://robinhoodchain.blockscout.com/tx/${hash}" target="_blank" rel="noopener">view the transaction</a>. Scan again in a minute to confirm it is gone.`);
    } catch (e) {
      btn.disabled = false; btn.textContent = label;
      say(escH(e && e.code === 4001 ? "Cancelled in the wallet. Nothing was sent." : (e && e.message) || "The wallet refused the request."));
    }
  });

  /* ---------------- live stats ---------------- */
  async function loadStats() {
    try {
      const r = await fetch("/api/stats"); if (!r.ok) return; const j = await r.json();
      const n = (v) => fmt(Math.max(0, Math.round(+v || 0)));
      $("#lsWallets").textContent = n(j.walletsScanned); $("#lsRisky").textContent = n(j.riskyApprovalsFound);
      $("#lsChecks").textContent = n(j.checks && j.checks.total); $("#lsStopped").textContent = n((+j.held || 0) + (+j.blocked || 0));
      $("#lsIdx").textContent = n(j.index && j.index.wallets);
      const d = new Date(j.since); if (!isNaN(d)) $("#lsSince").textContent = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      // the counters only show once there is something to count; the index line is shown from the start
      const few = (+j.walletsScanned || 0) < 10;
      document.querySelectorAll("#liveStats .ls").forEach((el) => (el.hidden = few));
      $("#liveStats").hidden = false;
    } catch {}
  }
  if ($("#liveStats")) { let statsOn = false; onView($("#scan"), (v) => { if (v && !statsOn) { statsOn = true; loadStats(); setInterval(() => document.hidden || loadStats(), 30000); } }); }

  /* ---------------- live guard ---------------- */
  const gs = new S($("#isoGuard"), { u: 36 });
  gs.floor(0, 0, 9, 7);
  const GF = { in: [[1.7, 2.2], [1.7, 3.5], [3.6, 3.5]], fork: [[4.4, 2.6], [4.4, 1.6], [5.6, 1.6]], out: [[5.4, 4.3], [6.9, 4.3], [6.9, 4.8]], drain: [[1.6, 5.6], [3.6, 5.6], [3.6, 4.6]] };
  gs.flow(GF.in, { color: "#c2501f" }); gs.flow(GF.fork, { color: "#3d2a24" }); gs.flow(GF.out, { color: "#c2501f" }); gs.flow(GF.drain, { color: "#b3264a" });
  gs.box({ x: 1, y: 1, w: 1.3, d: 1.2, h: 1.5, c: "green", label: "agent", slots: ["MCP", "BOT"] });
  gs.box({ x: 5.6, y: 0.8, w: 1.2, d: 1.2, h: 1.1, c: "white", label: "fork", slots: ["SIM", "HEAD"] });
  gs.box({ x: 3.6, y: 2.6, w: 1.8, d: 1.8, h: 1.1, c: "black", label: "vigil", labelColor: "#ffc247", slots: ["SIM", "RULES"], top: "shield" });
  gs.box({ x: 6.3, y: 4.8, w: 1.5, d: 1.4, h: 1.2, c: "white", label: "chain", slots: ["RH", "RPC"], top: "fan" });
  gs.box({ x: 1, y: 5.1, w: 0.9, d: 0.9, h: 0.6, c: "red", label: "drain", labelColor: "#fff" });
  gs.finish(10);
  const SC = {
    ok: { want: "Swap 1.5 ETH → USDG", ms: "1.8s", sub: "router 0x7a2…c19 · contract · 412 days old", diff: [["m", "− 1.500000 ETH"], ["p", "+ 5,402.17 USDG"], ["m", "= allowance exact · 1.5 ETH"]], kv: [["Slippage", "0.2%"], ["Est. gas", "$0.04"], ["Risk score", "2 / 99"]], vt: "DRY RUN PASSED", vs: "Outcome matches the intent. Safe to sign.", t: ["Dry run passed", "slippage 0.2% · gas $0.04"] },
    bad: { want: "Approve WETH for 0x91c…7e2", ms: "1.6s", sub: "spender 0x91c…7e2 · externally owned · 0 days", diff: [["x", "∞ WETH allowance → 0x91c…7e2"], ["x", "spender can move all WETH, forever"], ["m", "= no tokens received"]], kv: [["Spender", "a wallet", 1], ["Allowance", "unlimited", 1], ["Risk score", "97 / 99", 1]], vt: "STOPPED BEFORE SIGNING", vs: "Unlimited approval to a plain wallet. Nothing was sent.", t: ["Drain stopped", "approve(MAX) to a wallet"] },
  };
  let gK = "ok", gBusy = false;
  function guardShow(k, still) {
    gK = k; const s = SC[k];
    $$("#pfSeg button").forEach((b) => b.classList.toggle("on", b.dataset.k === k));
    $("#pfWant").textContent = s.want; $("#pfMs").textContent = s.ms; $("#pfSub").textContent = s.sub;
    $("#pfDiff").innerHTML = s.diff.map(([c, t]) => `<div class="dl ${c}">${t}</div>`).join("");
    $("#pfKv").innerHTML = s.kv.map(([a, b, r]) => `<div class="kv">${a}<b class="${r ? "r" : ""}">${b}</b></div>`).join("");
    $("#pfVerdict").classList.toggle("bad", k === "bad"); $("#pfVt").textContent = s.vt; $("#pfVs").textContent = s.vs;
    $("#pfApprove").disabled = k === "bad"; $("#pfApprove").style.opacity = k === "bad" ? 0.4 : 1;
    if (!still) guardRun();
  }
  async function guardRun() {
    if (gBusy) return; gBusy = true;
    const t = $("#gToast"); t.classList.add("hide");
    if (gK === "ok") {
      const c = gs.chip(1.7, 2.2, 0.05, "green");
      await gs.move(c, GF.in.map((p) => [p[0], p[1], 0.05]), 900);
      await gs.move(c, [[3.6, 3.5, 0.05], [4.4, 2.6, 0.05]].concat(GF.fork.slice(1).map((p) => [p[0], p[1], 0.05])), 800);
      await gs.move(c, [[5.6, 1.6, 0.05], [4.4, 1.6, 0.05], [4.4, 2.6, 0.05], [5.4, 4.3, 0.05]].concat(GF.out.slice(1).map((p) => [p[0], p[1], 0.05])), 1100);
      c.remove();
    } else {
      const c = gs.chip(1.6, 5.6, 0.05, "red");
      await gs.move(c, GF.drain.map((p) => [p[0], p[1], 0.05]), 1100);
      gs.burst(3.6, 4.6, 0.3); c.remove();
    }
    const s = SC[gK]; $("#gtT").textContent = s.t[0]; $("#gtS").textContent = s.t[1];
    t.classList.toggle("bad", gK === "bad"); t.classList.remove("hide");
    gBusy = false;
  }
  $$("#pfSeg button").forEach((b) => (b.onclick = () => guardShow(b.dataset.k)));
  let guardSeen = false;
  onView($("#pf"), (v) => { if (v && !guardSeen) { guardSeen = true; guardShow("ok"); } });
  guardShow("ok", true);
  $("#gToast").classList.add("hide");

  /* ---------------- risk lab ---------------- */
  const LP = { blue: { size: 15, slip: 3, age: 98, tax: 0, unl: false, ver: true }, meme: { size: 35, slip: 45, age: 4, tax: 0, unl: false, ver: false }, drain: { size: 60, slip: 10, age: 1, tax: 0, unl: true, ver: false } };
  const lab = Object.assign({}, LP.blue);
  const sizeUsd = (v) => Math.round(Math.pow(v / 100, 2) * 50000 + 50);
  const slipPct = (v) => (v / 100 * 15).toFixed(1);
  const ageDays = (v) => Math.round(Math.pow(v / 100, 2.2) * 1200);
  const taxPct = (v) => Math.round(v / 100 * 50);
  const ticks = $("#gTicks");
  [0, 25, 60, 100].forEach((p) => { const a = Math.PI * (1 - p / 100); const x1 = 150 + Math.cos(a) * 100, y1 = 150 - Math.sin(a) * 100, x2 = 150 + Math.cos(a) * 92, y2 = 150 - Math.sin(a) * 92; ticks.innerHTML += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#4a3530" stroke-width="2"/>`; });
  function labRender() {
    const usd = sizeUsd(lab.size), slip = +slipPct(lab.slip), age = ageDays(lab.age);
    $("#vSize").textContent = "$" + fmt(usd); $("#vSlip").textContent = slip + "%"; $("#vAge").textContent = age + "d"; $("#vTax").textContent = taxPct(lab.tax) + "%";
    [["rSize", "size"], ["rSlip", "slip"], ["rAge", "age"], ["rTax", "tax"]].forEach(([id, k]) => { const r = $("#" + id); r.value = lab[k]; r.style.setProperty("--p", lab[k] + "%"); });
    $("#rTax").disabled = true;
    $$(".tgl").forEach((t) => t.querySelector(".sw").classList.toggle("on", !!lab[t.dataset.t]));
    const F = [];
    let s = 2;
    if (lab.unl) { s += 55; F.push([55, "Unlimited approval requested", "red"]); }
    if (!lab.ver) { s += 14; F.push([14, "Contract source not published (soon)", "amb"]); }
    if (age < 3) { s += 22; F.push([22, `Contract is ${age} day${age === 1 ? "" : "s"} old`, "amb"]); }
    else if (age < 30) { s += 8; F.push([8, `Contract is only ${age} days old`, "amb"]); }
    if (slip > 5) { s += 12; F.push([12, `Slippage ${slip}% invites sandwiching`, "amb"]); }
    else if (slip > 1.5) { s += 4; F.push([4, `Slippage ${slip}% is loose`, "g"]); }
    if (usd > 20000) { s += 10; F.push([10, `$${fmt(usd)} is above your review line`, "amb"]); }
    s = Math.min(99, s);
    $("#gVal").textContent = s;
    const arc = $("#gArc"); arc.style.strokeDashoffset = 377 * (1 - s / 100);
    const col = s >= 60 ? "#ff3d6e" : s >= 25 ? "#ffd24a" : "#ff5a1f";
    arc.style.stroke = col;
    const a = Math.PI * (1 - s / 100); const k = $("#gKnob"); k.setAttribute("cx", 150 + Math.cos(a) * 120); k.setAttribute("cy", 150 - Math.sin(a) * 120);
    const b = $("#gBadge");
    if (s >= 60) { b.className = "badge b-red"; b.textContent = "Blocked"; $("#gText").textContent = "Stopped before signing. Your agent is told why."; }
    else if (s >= 25) { b.className = "badge b-amb"; b.textContent = "Held for you"; $("#gText").textContent = "Waits in your dashboard for a tap."; }
    else { b.className = "badge b-acc"; b.textContent = "Auto-approved"; $("#gText").textContent = "Inside your rules. Signed and sent in one block."; }
    $("#fCount").textContent = "Findings · " + F.length;
    $("#fList").innerHTML = F.length ? "<ul>" + F.map(([p, t, c]) => `<li><b class="${c === "red" ? "red" : c === "amb" ? "amb" : "g"}">+${p}</b>${t}</li>`).join("") + "</ul>" : '<div class="ok">No issues found. Nothing for you to do.</div>';
  }
  [["rSize", "size"], ["rSlip", "slip"], ["rAge", "age"]].forEach(([id, k]) => ($("#" + id).oninput = (e) => { lab[k] = +e.target.value; $$("#presets button").forEach((b) => b.classList.remove("on")); labRender(); }));
  $$(".tgl").forEach((t) => { kb(t); t.onclick = () => { lab[t.dataset.t] = !lab[t.dataset.t]; labRender(); }; });
  $$("#presets button").forEach((b) => (b.onclick = () => { Object.assign(lab, LP[b.dataset.p]); $$("#presets button").forEach((x) => x.classList.toggle("on", x === b)); labRender(); }));
  $("#labReset").onclick = () => $("#presets button").click();
  labRender();

  /* ---------------- anatomy ---------------- */
  const STEPS = [["decode", "Decode", "What does this call do?"], ["cpu", "Simulate", "What would the chain do?"], ["eye", "Reputation", "Who is the counterparty?"], ["scale", "Your rules", "Does it fit your limits?"], ["shield", "Verdict", "Sign, hold or stop."]];
  const AN = {
    unl: { call: "approve(0x4b1e…9d0c, MAX) on WETH", end: "bad", badge: ["blocked", "b-red"], lines: [
      [["approve(address spender, uint256 amount)", ""], ["amount = 2²⁵⁶−1 (unlimited)", "warn"]],
      [["eth_simulateV1 @ head · 38ms", "k"], ["Approval: WETH → 0x4b1e…9d0c = ∞", "warn"], ["balance change: none", ""]],
      [["0x4b1e…9d0c has no code: a plain wallet", "bad"], ["first seen 2 hours ago", "warn"]],
      [["unlimited approval → block (+55)", "bad"], ["spender is a wallet → block (+50)", "bad"]],
      [["VERDICT: BLOCK · risk 99", "bad"], ["agent told: approve the exact amount to a router instead", "k"]]] },
    exact: { call: "approve(0x7a2f…c19e, 1.5 ETH) on WETH", end: "ok", badge: ["passed", "b-acc"], lines: [
      [["approve(address spender, uint256 amount)", ""], ["amount = 1.5 WETH (exact)", "ok"]],
      [["eth_simulateV1 @ head · 35ms", "k"], ["Approval: WETH → 0x7a2f…c19e = 1.5", "ok"]],
      [["0x7a2f…c19e: a contract, not a wallet", "ok"], ["deployed 412 days ago", "ok"]],
      [["exact amount → ok", "ok"], ["router on allowlist → ok", "ok"]],
      [["VERDICT: ALLOW · risk 1", "ok"], ["handed to your signer", "k"]]] },
    send: { call: "send 3 ETH to 0xd04c…11af", end: "hold", badge: ["held", "b-amb"], lines: [
      [["plain transfer · no calldata", ""], ["value = 3.0 ETH", ""]],
      [["eth_simulateV1 @ head · 29ms", "k"], ["− 3.000000 ETH from your wallet", "warn"]],
      [["0xd04c…11af: wallet, 214 days of history", "ok"]],
      [["3.0 ETH > review line 0.25 ETH → hold", "warn"], ["daily cap: 3.4 / 5.0 ETH used", "k"]],
      [["VERDICT: REVIEW · risk 31", "warn"], ["waiting for your tap in the dashboard", "k"]]] },
  };
  $("#anSteps").insertAdjacentHTML("beforeend", STEPS.map(([ic, t, s], i) => `<div class="st" data-i="${i}"><div class="ic">${icon(ic, 20)}</div><b>${t}</b><small>${s}</small></div>`).join(""));
  let anK = "unl", anRun = 0, anStep = -1;
  function anTerm(i) {
    const d = AN[anK];
    $("#anTerm").innerHTML = `<div class="tl">Step ${i + 1}/5 · ${STEPS[i][1]}</div>` + d.lines[i].map(([t, c]) => `<div class="ln ${c}">${t}</div>`).join("");
  }
  async function anPlay() {
    const id = ++anRun, d = AN[anK];
    $("#anCall").textContent = d.call;
    const bd = $("#anBadge"); bd.className = "badge"; bd.textContent = "checking…";
    const st = $$(".st", $("#anSteps"));
    st.forEach((s) => (s.className = "st"));
    $("#anBar").style.width = "0";
    $("#anTerm").innerHTML = '<div class="ln k">waiting for transaction…</div>';
    await sleep(500);
    for (let i = 0; i < 5; i++) {
      if (id !== anRun) return;
      st.forEach((s, j) => (s.className = "st" + (j < i ? " done" : j === i ? " cur" : "")));
      $("#anBar").style.width = (i / 4) * 80 + "%";
      anStep = i; anTerm(i);
      await sleep(1100);
    }
    if (id !== anRun) return;
    st.forEach((s) => (s.className = "st done"));
    st[4].className = "st " + (d.end === "bad" ? "bad" : d.end === "hold" ? "hold" : "done");
    bd.className = "badge " + d.badge[1]; bd.textContent = d.badge[0];
  }
  $$("#anTabs button[data-k]").forEach((b) => (b.onclick = () => { anK = b.dataset.k; $$("#anTabs button[data-k]").forEach((x) => x.classList.toggle("on", x === b)); anPlay(); }));
  $("#anReplay").onclick = anPlay;
  $$(".st", $("#anSteps")).forEach((s) => (s.onmouseenter = () => { if (s.classList.contains("done") || s.classList.contains("cur") || s.classList.contains("bad") || s.classList.contains("hold")) anTerm(+s.dataset.i); }));
  let anSeen = false;
  onView($("#anSteps"), (v) => { if (v && !anSeen) { anSeen = true; anPlay(); } });

  /* ---------------- threats ---------------- */
  const TH = [
    ["Approvals", "Unlimited approval", "b", "approve(0x4b…9d0c, 115792089237316195423570985008687907853269984665640564039457584007913129639935)", "A MAX allowance lets the spender take every unit of that token you will ever hold, long after this trade is over.", "Blocked by default. Your agent is told to approve only what the trade needs."],
    ["Approvals", "Operator over a whole collection", "b", "setApprovalForAll(0x2e…41a7, true)", "One call hands over every NFT in the collection, including ones you buy later.", "Blocked by default. Turn it into a hold from your rules if you really need it."],
    ["Approvals", "Approval to a plain wallet", "b", "approve(0x91c…7e2 /* no code */, 2500e6)", "Routers and pools are contracts. A spender with no code is almost always a person waiting to collect.", "Always blocked. There is no legitimate trade that needs this."],
    ["Approvals", "Off-chain Permit signature", "s", "eth_signTypedData_v4 { Permit2: spender 0x…, amount MAX }", "A signature, not a transaction, that grants an allowance. Nothing appears on-chain until it is used.", "On the roadmap. Today the RPC proxy refuses typed-data signing outright."],
    ["Counterparty", "Flagged contract", "s", "swapExactTokensForETH(…) → 0x6f…be01 [flagged]", "The target or spender is already marked as a scam by the explorer.", "On the roadmap: explorer and community scam flags."],
    ["Counterparty", "Unpublished source", "s", "call 0xa3…22c4 · bytecode only, no source", "Nobody can read what the contract does. That is not always malicious, but it should be your call.", "On the roadmap: hold calls to contracts with no published source."],
    ["Counterparty", "Freshly deployed contract", "h", "addLiquidity → pool 0x58…f0a1 (deployed 4 min ago)", "Rug pools and fake routers rarely live long. Age is a cheap, strong signal.", "Held while the contract is younger than your minimum age. On the public RPC that covers contracts deployed in the last ~10 minutes; an archive RPC covers the full 24 h."],
    ["Counterparty", "Outside your allowlist", "h", "call 0x13…77de · not in allowlist", "With allowlist-only mode on, anything you have not approved before needs you.", "Held when allowlist-only mode is on; ignored when it is off."],
    ["Execution", "Reverting transaction", "b", "simulate → execution reverted: INSUFFICIENT_OUTPUT_AMOUNT", "The chain would reject it anyway, and you would still pay gas.", "Blocked, with the revert reason passed back to the agent."],
    ["Execution", "Value out, nothing back", "h", "call 0x5e…91aa · sim: −100 USDG, −0.8 ETH, +0", "Assets leave through a contract and nothing comes back, or they land in a plain wallet.", "Held, with the full balance diff in front of you."],
    ["Execution", "Honeypot token", "s", "buy OK · simulated sell: transfer reverted", "You can buy but never sell, or the sell is taxed into dust.", "On the roadmap: a simulated sell right after every buy."],
    ["Spending", "Over the per-send limit", "h", "value 6.0 ETH > max per send 2.0 ETH", "A single send larger than you allowed the agent to make on its own.", "Held for one tap. Raise the limit yourself if it is routine."],
    ["Spending", "Token outflow caps", "s", "transfer 25,000 USDG > token cap 10,000", "ETH caps today; per-token caps for stablecoins and other tokens are next.", "On the roadmap: caps in any token, priced in USD."],
    ["Spending", "Daily cap reached", "b", "today 4.9 ETH + 0.5 ETH > cap 5.0 ETH", "A looping or hijacked agent can only spend what the cap allows.", "Blocked until older sends roll out of the 24-hour window, or until you raise the cap."],
  ];
  const TB = { b: ["Blocked", "b-red", "", "ban"], h: ["Held for you", "b-amb", "h", "hold"], s: ["Soon", "b-mute", "s", "clock"] };
  let thF = "All", thAll = false;
  const cats = ["All", "Approvals", "Counterparty", "Execution", "Spending"];
  $("#thFlt").innerHTML = cats.map((c) => `<button class="${c === "All" ? "on" : ""}" data-c="${c}">${c}<sup>${c === "All" ? TH.length : TH.filter((t) => t[0] === c).length}</sup></button>`).join("");
  $("#thList").innerHTML = TH.map(([c, t, k, code, ex, rs], i) => `<div class="th" data-c="${c}" data-i="${i}"><div class="tt"><div><span class="label">${c}</span><h4>${t}</h4></div><div class="rt"><span class="badge ${TB[k][1]}">${TB[k][0]}</span><span class="pm">+</span></div></div><div class="bd"><div><pre>› ${code}</pre><p class="ex">${ex}</p><div class="rs ${TB[k][2]}">${icon(TB[k][3], 15)}<span>${rs}</span></div></div></div></div>`).join("");
  function thRender() {
    let shown = 0;
    $$(".th").forEach((el) => {
      const ok = thF === "All" || el.dataset.c === thF;
      const vis = ok && (thAll || thF !== "All" || shown < 6);
      if (vis) shown++;
      el.classList.toggle("hid", !vis);
    });
    $("#thMore").style.display = thF === "All" && !thAll ? "" : "none";
  }
  $$("#thFlt button").forEach((b) => (b.onclick = () => { thF = b.dataset.c; $$("#thFlt button").forEach((x) => x.classList.toggle("on", x === b)); thRender(); }));
  $("#thN").textContent = TH.filter((t) => t[2] !== "s").length;
  $("#thAllN").textContent = TH.length;
  $$(".th").forEach((el) => { const tt = $(".tt", el); kb(tt); tt.setAttribute("aria-expanded", el.classList.contains("open")); el.onclick = () => { el.classList.toggle("open"); tt.setAttribute("aria-expanded", el.classList.contains("open")); }; });
  $("#thMore").onclick = () => { thAll = true; thRender(); };
  $(".th").classList.add("open"); $(".th .tt").setAttribute("aria-expanded", "true");
  thRender();

  /* ---------------- why: routing scene ---------------- */
  const ws = new S($("#isoWhy"), { u: 30 });
  ws.floor(0, 0, 8, 8);
  const WN = [
    { id: "dex", x: 0.7, y: 0.8, h: 1.4, c: "mint", label: "dex", slots: ["AMM", "V3"] },
    { id: "clob", x: 3.6, y: 0.4, h: 1.0, c: "green", label: "clob", slots: ["BID", "ASK"] },
    { id: "rfq", x: 6.4, y: 1.0, h: 1.2, c: "white", label: "rfq", slots: ["MM", "MM"] },
    { id: "perp", x: 6.4, y: 4.0, h: 1.6, c: "mint", label: "perp", slots: ["LONG", "SHORT"] },
    { id: "pool", x: 5.6, y: 6.6, h: 0.9, c: "white", label: "pool", slots: ["LP"] },
    { id: "bridge", x: 0.6, y: 5.6, h: 0.7, c: "sand", label: "bridge" },
  ];
  const WC = [4, 4];
  WN.forEach((n) => { n.cx = n.x + 0.5; n.cy = n.y + 0.5; ws.flow([[WC[0], WC[1]], [WC[0], n.cy], [n.cx, n.cy]], { color: "#3d2a24" }); });
  ws.box({ x: 3.2, y: 3.2, w: 1.6, d: 1.6, h: 1.0, c: "black", label: "vigil", labelColor: "#ffc247", slots: ["ROUTE"], top: "shield" });
  WN.forEach((n) => { const g = ws.box(Object.assign({ w: 1, d: 1 }, n)); g.addEventListener("click", () => whyRoute(n)); });
  ws.finish(6);
  let routed = 0;
  async function whyRoute(n) {
    const c = ws.chip(WC[0], WC[1], 0.05, "green", 0.28);
    await ws.move(c, [[WC[0], WC[1], 0.05], [WC[0], n.cy, 0.05], [n.cx, n.cy, 0.05]], 700);
    ws.burst(n.cx, n.cy, n.h, "#ffc247"); c.remove();
    $("#routed").textContent = ++routed;
  }
  let whyVis = false;
  onView($("#isoWhy"), (v) => (whyVis = v));
  setInterval(() => { if (whyVis) whyRoute(pick(WN)); }, 2200);

  // guard rules
  const rulesCount = () => ($("#rulesOn").textContent = $$(".rl .sw.on").length + 2 + " ACTIVE");
  $$(".rl").forEach((r) => (kb(r), r.onclick = () => { const sw = $(".sw", r), tg = $(".tg", r); sw.classList.toggle("on"); tg.classList.toggle("on"); tg.firstChild.textContent = sw.classList.contains("on") ? "ON" : "OFF"; rulesCount(); }));
  const ethR = (id, out, max) => { const r = $(id); const f = () => { r.style.setProperty("--p", r.value + "%"); $(out).textContent = (r.value / 100 * max).toFixed(1) + " ETH"; }; r.oninput = f; f(); };
  ethR("#rMax", "#vMax", 10); ethR("#rCap", "#vCap", 20);
  rulesCount();

  // week chart
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const WK = DAYS.map(() => ({ g: rnd(0.4, 1.6), r: Math.round(rnd(0, 3)) }));
  $("#wChart").innerHTML = DAYS.map((d, i) => `<div class="c${i === 6 ? " on" : ""}" data-i="${i}"><div class="bars"><i style="height:0"></i><i class="r" style="height:0"></i></div><span>${d}</span></div>`).join("");
  const wSel = (i) => {
    $$("#wChart .c").forEach((c, j) => c.classList.toggle("on", j === i));
    const upTo = WK.slice(0, i + 1);
    $("#wGas").textContent = "$" + upTo.reduce((a, b) => a + b.g, 0).toFixed(2);
    $("#wRisk").textContent = upTo.reduce((a, b) => a + b.r, 0);
    $("#wDay").textContent = DAYS[i].toUpperCase();
  };
  $$("#wChart .c").forEach((c) => { kb(c, DAYS[+c.dataset.i]); c.onclick = () => wSel(+c.dataset.i); });
  onView($("#wChart"), (v) => { if (!v) return; $$("#wChart .c").forEach((c, i) => { const b = $$("i", c); b[0].style.height = WK[i].g / 1.6 * 85 + "%"; b[1].style.height = Math.max(4, WK[i].r / 3 * 60) + "%"; }); });
  wSel(6);
  $("#wLog").innerHTML = [["14:02:11", "swap 1.5 ETH → USDG", "gas $0.04", 0], ["14:02:37", "approve MAX → 0x4b…9d0c", "blocked", 1], ["14:03:02", "add LP · USDG/ETH", "gas $0.06", 0]].map(([t, a, r, b]) => `<div class="wl"><span class="tm">${t}</span><i class="${b ? "r" : ""}"></i>${a}<span class="rt ${b ? "r" : ""}">${r}</span></div>`).join("");

  /* ---------------- use cases ---------------- */
  const UC = [
    { t: "Let the AI trade. Sleep anyway.", p: "Ask Claude to rotate into tokenized stocks or chase a new pool. Every send it makes is rehearsed first, and anything risky is shown to you in plain words and waits for your tap.", l: ["Unlimited approvals never go through", "A daily cap the agent cannot lift", "Scan old approvals and see what to revoke"], c: ["Scan my approvals →", "#scan"], s: "traders · session", chat: [["me", "you", "Put 0.3 ETH into the new TSLA/ETH pool"], ["ag", "agent", "Drafted: approve TSLA + add liquidity"], ["vg", "vigil", "Held: pool contract deployed 5 hours ago"], ["me", "you", "Skip it. Check again next week."]] },
    { t: "Swap one URL. Keep your code.", p: "Point your bot's RPC at Vigil. Reads go straight through; every signed send is simulated first. Held and blocked sends come back as a JSON-RPC error your bot already knows how to handle.", l: ["Works with viem, ethers and web3.py", "Signing stays local; signing methods are refused", "Held sends release with the same signed bytes"], c: ["Read the RPC docs →", "docs.html#rpc"], s: "grid-runner · rpc", chat: [["ag", "bot", "<code>eth_sendRawTransaction 0x02f8…</code>"], ["vg ok", "vigil", "allow · risk 3 · hash 0x8c1…e4"], ["ag", "bot", "<code>eth_sendRawTransaction 0x02f9…</code>"], ["vg bad", "vigil", "-32003 blocked: unlimited approval to 0x91c…7e2"]] },
    { t: "Give Claude tools with a fence.", p: "One command adds Vigil as an MCP server. The agent can simulate, submit and read your rules, but it can never change them. When something is refused, the tool result says why and what to do instead.", l: ["Seven tools, loaded on demand", "Rules are read-only to the agent", "Every call lands in the same audit log"], c: ["MCP quickstart →", "docs.html#mcp"], s: "claude-code · mcp", chat: [["me", "you", "Approve the router so you can swap my USDG"], ["ag", "agent", "Calling simulate_tx: approve(router, MAX)"], ["vg bad", "vigil", "block: unlimited approval. Approve 250 USDG instead."], ["ag", "agent", "Retried with 250 USDG. Passed, risk 1."]] },
  ];
  let ucRun = 0;
  async function ucShow(i) {
    const u = UC[i], id = ++ucRun;
    $$("#uTabs button").forEach((b) => b.classList.toggle("on", +b.dataset.k === i));
    $("#uT").textContent = u.t; $("#uP").textContent = u.p; $("#uS").textContent = u.s;
    $("#uL").innerHTML = u.l.map((x) => `<li>${icon("check", 18)}${x}</li>`).join("");
    $("#uC").textContent = u.c[0]; $("#uC").href = u.c[1];
    const box = $("#uChat"); box.innerHTML = "";
    for (const [c, who, txt] of u.chat) {
      const m = document.createElement("div"); m.className = "msg " + c; m.innerHTML = `<small>${who}</small>${txt}`; box.appendChild(m);
      await sleep(60); if (id !== ucRun) return; m.classList.add("in");
      await sleep(900); if (id !== ucRun) return;
    }
  }
  $$("#uTabs button").forEach((b) => (b.onclick = () => ucShow(+b.dataset.k)));
  let ucSeen = false;
  onView($("#uChat"), (v) => { if (v && !ucSeen) { ucSeen = true; ucShow(0); } });

  /* ---------------- audit log ---------------- */
  const AG = ["claude-desk", "grid-runner", "lp-keeper", "dca-weekly", "cursor-ops"];
  const ACT = [
    ["swap 1.5 ETH → USDG", "AMM v3", "p"], ["swap 400 USDG → NVDA", "AMM v2", "p"], ["limit buy 0.8 ETH @ 3,520", "CLOB", "p"], ["add liquidity ETH/USDG", "Pool 0.05%", "p"],
    ["swap 900 USDG → HOOD", "RFQ", "p"], ["approve MAX → 0x4b…9d0c", "unknown", "b"], ["setApprovalForAll → 0x2e…41a7", "unknown", "b"], ["swap 0.3 ETH → PEPE2", "AMM v2", "n"],
    ["send 3 ETH → 0xd0…11af", "transfer", "n"], ["swap 50 USDG → AAPL", "AMM v3", "p"], ["remove liquidity ETH/USDG", "Pool 0.3%", "p"], ["swap 2 ETH → USDG", "reverts", "b"],
  ];
  const SN = { p: "Passed", b: "Blocked", n: "Needs you" };
  let auF = "all", auOn = true, auP = 18424, auB = 1241;
  function auRow() {
    const a = pick(ACT), now = new Date();
    const r = document.createElement("div");
    r.className = "ar"; r.dataset.s = a[2];
    const gas = a[2] === "b" ? "…" : "$0.0" + Math.ceil(rnd(1, 8));
    r.innerHTML = `<span class="m">${now.toTimeString().slice(0, 8)}</span><span class="m agent">${pick(AG)}</span><span class="act">${a[0]}<small>${a[1]}</small></span><span><span class="st2 ${a[2]}">${SN[a[2]]}</span></span><span class="num gas">${gas}</span><span class="num sim">${rnd(0.9, 2.8).toFixed(1)}s</span><span class="cv">${icon("cv", 15)}</span>
      <div class="arx"><div class="bxx"><span class="label">Simulated change</span>${a[2] === "b" ? '<div class="l red">∞ allowance granted to an unknown spender</div>' : '<div class="l">− ' + a[0].replace(/^\w+ /, "").split("→")[0] + '</div><div class="l acc">+ received as quoted</div>'}</div><div class="bxx"><span class="label">Why</span>${a[2] === "p" ? "Inside every rule. Contract older than your hold window." : a[2] === "b" ? "Unlimited approval or revert. Stopped before signing." : "Above your review line or a young contract. Waiting for your tap."}</div></div>`;
    kb(r); r.onclick = () => r.classList.toggle("open");
    if (a[2] === "b") auB++; else if (a[2] === "p") auP++;
    $("#auP").textContent = fmt(auP); $("#auB").textContent = fmt(auB);
    const T = $("#auT"); T.prepend(r);
    if (auF !== "all" && a[2] !== auF) r.style.display = "none";
    $$(".ar", T).slice(16).forEach((x) => x.remove());
  }
  for (let i = 0; i < 9; i++) auRow();
  let auVis = false;
  onView($("#auT"), (v) => (auVis = v), 0.1);
  setInterval(() => { if (auOn && auVis) auRow(); }, 2000);
  $$("#auF button").forEach((b) => (b.onclick = () => { auF = b.dataset.f; $$("#auF button").forEach((x) => x.classList.toggle("on", x === b)); $$("#auT .ar").forEach((r) => (r.style.display = auF === "all" || r.dataset.s === auF ? "" : "none")); }));
  $("#auPause").onclick = function () { auOn = !auOn; this.classList.toggle("off", !auOn); this.childNodes[1].textContent = auOn ? "Pause" : "Resume"; };

  /* ---------------- live chain ---------------- */
  const rpc = async (method, params) => {
    const r = await fetch("/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params || [] }) });
    const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
  };
  const hist = [];
  let chainVis = false, chainBusy = false, lastN = 0;
  let chainSeeded = false;
  async function chainSeed() {
    chainSeeded = true;
    const n = parseInt(await rpc("eth_blockNumber"), 16);
    for (let k = n - 39; k < n; k += 8) {
      const bs = await Promise.all(Array.from({ length: Math.min(8, n - k) }, (_, i) => rpc("eth_getBlockByNumber", ["0x" + (k + i).toString(16), false]).catch(() => null)));
      for (const b of bs) if (b) hist.push({ n: parseInt(b.number, 16), t: parseInt(b.timestamp, 16), tx: b.transactions.length });
    }
  }
  async function chainTick() {
    if (chainBusy) return; chainBusy = true;
    try {
      if (!chainSeeded) await chainSeed();
      const b = await rpc("eth_getBlockByNumber", ["latest", false]);
      const n = parseInt(b.number, 16);
      if (n !== lastN) {
        lastN = n;
        if (!hist.length || hist[hist.length - 1].n < n) hist.push({ n, t: parseInt(b.timestamp, 16), tx: b.transactions.length });
        if (hist.length > 40) hist.shift();
        $("#chSt").textContent = "Live · chain 4663";
        const bn = $("#chBn"); bn.textContent = "#" + fmt(n); bn.classList.add("on");
        $("#chTx").textContent = b.transactions.length;
        $("#chFee").textContent = b.baseFeePerGas ? (parseInt(b.baseFeePerGas, 16) / 1e9).toFixed(3) : "–";
        $("#chGas").textContent = fmt(parseInt(b.gasUsed, 16));
        if (hist.length > 1) {
          const a = hist[0], z = hist[hist.length - 1];
          const dt = z.t - a.t;
          $("#chPace").textContent = dt > 0 ? ((z.n - a.n) / dt).toFixed(1) : "4+";
        }
        const mx = Math.max(1, ...hist.map((h) => h.tx));
        $("#chBars").innerHTML = hist.map((h) => `<i style="height:${Math.max(3, (h.tx / mx) * 100)}%"></i>`).join("");
        $("#chFt").textContent = "last " + hist.length + " blocks";
      }
    } catch (e) {
      $("#chSt").textContent = "RPC unreachable · retrying";
    }
    chainBusy = false;
  }
  onView($("#chain"), (v) => { chainVis = v; if (v) chainTick(); }, 0.05);
  setInterval(() => { if (chainVis) chainTick(); }, 1000);

  /* ---------------- how it works ---------------- */
  const hs = new S($("#isoHow"), { u: 34 });
  hs.floor(0, 0, 15, 5);
  const HX = [1.6, 5.6, 9.6, 13.4];
  hs.flow([[HX[0], 2.5], [HX[3], 2.5]], { color: "#3d2a24" });
  hs.box({ x: 1, y: 1.8, w: 1.3, d: 1.3, h: 1.6, c: "green", label: "agent", slots: ["MCP", "BOT"] });
  hs.box({ x: 5, y: 1.8, w: 1.4, d: 1.3, h: 1.1, c: "white", label: "simulate", slots: ["FORK", "HEAD"] });
  hs.box({ x: 9, y: 1.7, w: 1.6, d: 1.5, h: 1.2, c: "black", label: "release", labelColor: "#ffc247", slots: ["PASS", "HOLD"], top: "shield" });
  hs.box({ x: 12.6, y: 1.8, w: 1.5, d: 1.4, h: 1.4, c: "white", label: "chain", slots: ["RH", "L2", "RPC"], top: "fan" });
  hs.finish(0);
  const HS = [["Plug in once", "Paste a single endpoint into Claude, Cursor or your own bot. No per-venue SDKs, no API maze."], ["Rehearse every send", "Each transaction runs on a fork of the head block. You see the real balance change, not a guess."], ["Release on your terms", "Inside your rules it goes straight to your signer. Anything else waits for your tap, or dies before the chain."]];
  const hChip = hs.chip(HX[0], 2.5, 0.05, "green");
  let hK = 0, hBusy = false;
  async function howGo(k) {
    $$("#hSteps button").forEach((b) => b.classList.toggle("on", +b.dataset.k === k));
    $("#hT").textContent = HS[k][0]; $("#hP").textContent = HS[k][1];
    if (hBusy) return; hBusy = true;
    const tx = k === 0 ? HX[0] : k === 1 ? HX[1] : HX[3];
    const from = hChip.__at[0];
    if (k === 0 && from > HX[0]) { hChip.setAttribute("opacity", 0); hs.place(hChip, HX[0], 2.5, 0.05); }
    else await hs.move(hChip, [[from, 2.5, 0.05], [tx, 2.5, 0.05]], Math.max(400, Math.abs(tx - from) * 160));
    hs.burst(tx, 2.5, 0.2, "#ffc247");
    hChip.setAttribute("opacity", 1);
    hK = k; hBusy = false;
  }
  $$("#hSteps button").forEach((b) => (b.onclick = () => { howAuto = false; howGo(+b.dataset.k); }));
  let howAuto = true, howVis = false;
  onView($("#isoHow"), (v) => (howVis = v));
  howGo(0);
  setInterval(() => { if (howAuto && howVis) howGo((hK + 1) % 3); }, 3200);

  /* ---------------- security scene ---------------- */
  const ss = new S($("#isoSec"), { u: 32 });
  ss.floor(0, 0, 8, 8);
  const SR = [{ x: 0.6, y: 1.2 }, { x: 6.3, y: 0.8 }, { x: 0.5, y: 5.8 }, { x: 6.4, y: 5.4 }];
  SR.forEach((r) => ss.flow([[r.x + 0.45, r.y + 0.45], [4, r.y + 0.45], [4, 4]], { color: "#b3264a" }));
  ss.flow([[4, 4], [4, 7]], { color: "#c2501f" });
  ss.box({ x: 3.5, y: 0.6, w: 1, d: 1, h: 0.6, c: "white" });
  ss.box({ x: 1.2, y: 3.4, w: 0.9, d: 0.9, h: 0.5, c: "white" });
  ss.box({ x: 3.2, y: 3.2, w: 1.6, d: 1.6, h: 1.1, c: "black", label: "vigil", labelColor: "#ffc247", slots: ["RULES"], top: "shield" });
  ss.box({ x: 3.55, y: 6.4, w: 0.9, d: 0.9, h: 0.9, c: "green", label: "wallet", slots: ["", ""] });
  let secN = 0;
  SR.forEach((r) => {
    const g = ss.box({ x: r.x, y: r.y, w: 0.9, d: 0.9, h: 0.55, c: "red", x2: true });
    g.addEventListener("click", async () => {
      if (g.__dead) return; g.__dead = true;
      const c = ss.chip(r.x + 0.45, r.y + 0.45, 0.05, "red", 0.26);
      await ss.move(c, [[r.x + 0.45, r.y + 0.45, 0.05], [4, r.y + 0.45, 0.05], [4, r.y < 4 ? 3.2 : 4.8, 0.05]], 700);
      ss.burst(4, r.y < 4 ? 3.2 : 4.8, 0.3); c.remove();
      g.style.transition = "opacity .4s"; g.style.opacity = 0.25;
      $("#secN").textContent = ++secN;
      if (ss.items.filter((x) => x.__dead).length === SR.length) setTimeout(() => ss.items.forEach((x) => { if (x.__dead) { x.__dead = false; x.style.opacity = 1; } }), 1600);
    });
  });
  ss.finish(8);

  /* ---------------- compare ---------------- */
  const CMP = [["Before you sign", "A fork simulation with a plain-words diff", "Blind signing of raw hex"], ["Speed", "One endpoint, a verdict in seconds", "A dozen SDKs and slow bots"], ["Failed calls", "Reverts caught before gas is spent", "Gas burned on sends that fail"], ["Approvals", "Exact amounts, MAX blocked", "Unlimited approvals by default"], ["Spending", "Daily caps the agent cannot lift", "Whatever the bot decides"], ["Audit trail", "A live dashboard of every verdict", "Nothing written down"], ["When it goes wrong", "It dies before it reaches the chain", "You find out on the explorer"]];
  $("#cmp").insertAdjacentHTML("beforeend", CMP.map(([a, b, c]) => `<div class="cr"><div>${a}</div><div><span class="yes">${icon("check", 12)}</span>${b}</div><div><span class="no"><svg width="8" height="8" viewBox="0 0 8 8"><path d="M1 4h6" stroke="currentColor" stroke-width="1.5"/></svg></span>${c}</div></div>`).join(""));

  /* ---------------- integrate ---------------- */
  const O = "https://vigilshield.xyz";
  const CODE = [
    ["Claude Code", "shell", `claude mcp add --transport http vigil ${O}/api/mcp \\\n  --header "Authorization: Bearer vgl_YOUR_KEY"`, "One command. Claude gets simulate_tx, submit_signed_tx and five more tools."],
    ["Cursor / Desktop", "json", `{\n  "mcpServers": {\n    "vigil": {\n      "url": "${O}/api/mcp",\n      "headers": { "Authorization": "Bearer vgl_YOUR_KEY" }\n    }\n  }\n}`, "Paste into your MCP config and restart the client."],
    ["viem", "ts", `import { createWalletClient, http } from "viem";\n\nconst wallet = createWalletClient({\n  account,\n  chain: robinhoodChain, // id 4663\n  transport: http("${O}/api/rpc/vgl_YOUR_KEY"),\n});`, "Reads pass straight through. Every eth_sendRawTransaction is checked first."],
    ["web3.py", "python", `from web3 import Web3\n\nw3 = Web3(Web3.HTTPProvider("${O}/api/rpc/vgl_YOUR_KEY"))\ntx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)`, "Held or blocked sends raise a -32003 error with the reasons."],
    ["REST", "shell", `curl -X POST ${O}/api/v1/check \\\n  -H "Authorization: Bearer vgl_YOUR_KEY" \\\n  -H "content-type: application/json" \\\n  -d '{"from":"0xYourAgent","to":"0xRouter","value_eth":"0.01","data":"0x…"}'`, "Returns a verdict (allow, review or block), a risk score and the reasons."],
  ];
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const hl = (s) => esc(s).replace(/(&quot;|"[^"\n]*")/g, '<span class="s">$1</span>').replace(/(\/\/[^\n]*)/g, '<span class="c">$1</span>').replace(/\b(import|from|const|curl|claude)\b/g, '<span class="k">$1</span>');
  $("#cTabs").innerHTML = CODE.map((c, i) => `<button class="${i ? "" : "on"}" data-i="${i}">${c[0]}</button>`).join("");
  let cI = 0;
  const cShow = (i) => { cI = i; $$("#cTabs button").forEach((b) => b.classList.toggle("on", +b.dataset.i === i)); $("#cLang").textContent = CODE[i][1]; $("#cPre").innerHTML = hl(CODE[i][2]); $("#cFoot").textContent = CODE[i][3]; };
  $$("#cTabs button").forEach((b) => (b.onclick = () => cShow(+b.dataset.i)));
  $("#cCopy").onclick = function () { navigator.clipboard.writeText(CODE[cI][2]).then(() => { this.lastChild.textContent = "Copied"; setTimeout(() => (this.lastChild.textContent = "Copy"), 1400); }); };
  cShow(0);

  /* ---------------- roadmap ---------------- */
  onView($("#rmBar"), (v) => { if (v) $("#rmBar").style.width = (6 / 14) * 100 + "%"; });

  /* ---------------- faq ---------------- */
  const FAQ = [
    ["Does Vigil ever hold my keys or funds?", "No. Vigil sits between your agent and the chain and only decides whether a transaction reaches your signer. Keys stay in your wallet, and nothing moves without a signature you control."],
    ["How long does a check take?", "The fork replay itself is quick; with the contract and approval lookups, most verdicts come back within a few seconds. Lookups are cached, so repeat targets are faster."],
    ["What gets stopped?", "Approvals to plain wallets, unlimited and operator-wide approvals (unless the spender is on your allowlist), calls that revert on the fork, and sends that would break your daily cap. Sends over your per-send limit, contracts younger than your hold window, and calls where assets leave and nothing comes back are held for your tap instead."],
    ["Will my bot get slower?", "Reads pass straight through to the chain. Only sends are checked, and the check is a single simulation against the head block, so the added latency is small next to block time and network hops."],
    ["Which agents work with it?", "Anything that speaks MCP (Claude Code, Claude Desktop, Cursor), anything that takes an RPC URL (viem, ethers, web3.py), and anything that can send an HTTP request."],
    ["What does it cost?", "Nothing during the beta. Your agent still pays normal network gas for the transactions it actually sends."],
  ];
  $("#qa").innerHTML = FAQ.map(([q, a], i) => `<div class="q${i ? "" : " open"}"><button>${q}<i>+</i></button><div class="a"><div><p>${a}</p></div></div></div>`).join("");
  $$("#qa .q button").forEach((b) => (b.onclick = () => b.parentElement.classList.toggle("open")));
})();

/* $VIGIL contract, X handle, Buy link and burns: set in /studio (served at /api/token); site/token.json is the fallback */
(async () => {
  const get = async (u) => { try { const r = await fetch(u, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
  const t = (await get("/api/token")) || (await get("token.json?t=" + Date.now())) || {};
  const ca = /^0x[0-9a-fA-F]{40}$/.test(t.ca || "") ? t.ca : "";
  const x = /^[A-Za-z0-9_]{1,15}$/.test(t.x || "") ? t.x : "";
  const buy = /^https:\/\/[^\s"'<>]{4,300}$/.test(t.buy || "") ? t.buy : "";
  const sym = /^[A-Z0-9]{1,12}$/.test(t.symbol || "") ? t.symbol : "VIGIL";
  const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const txt = document.getElementById("caText"), side = document.querySelector(".tk .side");
  if (ca) {
    const btn = document.getElementById("caCopy"), ex = document.getElementById("caExplorer");
    if (txt) { txt.textContent = ca; txt.title = ca; }
    if (btn) {
      btn.disabled = false;
      btn.onclick = async () => {
        try { await navigator.clipboard.writeText(ca); } catch { const r = document.createRange(); r.selectNodeContents(txt); getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand("copy"); }
        const old = btn.innerHTML; btn.textContent = "Copied"; setTimeout(() => (btn.innerHTML = old), 1600);
      };
    }
    if (ex) { ex.href = "https://robinhoodchain.blockscout.com/token/" + ca; ex.classList.remove("soon"); }
    // the top bar points buyers straight to the official card (CA, Copy, Buy) instead of the product pitch
    const bar = document.querySelector(".bar a");
    if (bar) {
      bar.href = "#token";
      const up = bar.querySelector(".up"), nm = bar.querySelector(".nm"), tx = bar.querySelector(".tx");
      if (up) up.textContent = "$" + sym + " is live";
      if (nm) nm.textContent = "$" + sym; // phones hide .up: the ticker still shows here
      if (tx) tx.textContent = "CA " + ca.slice(0, 6) + "…" + ca.slice(-4) + (buy ? " · Copy / Buy" : " · Copy");
    }
    if (buy && side && !document.getElementById("tkBuy")) {
      const a = document.createElement("a"); a.id = "tkBuy"; a.className = "buy"; a.href = buy; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Buy $" + sym;
      side.insertBefore(a, side.firstChild);
    }
    const burned = t.burned && +t.burned.total > 0 ? t.burned : null;
    if (burned && txt && !document.getElementById("tkBurn")) {
      const p = document.createElement("p"); p.id = "tkBurn"; p.className = "burnline";
      p.textContent = "Burned: " + fmt(burned.total) + " $" + sym + (burned.pctOfSupply != null ? " (" + burned.pctOfSupply.toFixed(2) + "% of supply)" : "");
      txt.closest(".ca").insertAdjacentElement("afterend", p);
    }
  }
  if (x) {
    const url = "https://x.com/" + x, a = document.getElementById("tkX");
    if (a) { a.href = url; a.classList.remove("soon"); a.lastChild.textContent = "@" + x + " on X"; }
    const ul = document.getElementById("ftRes");
    if (ul && !ul.querySelector('a[href^="https://x.com/"]')) { const li = document.createElement("li"); li.innerHTML = '<a href="' + url + '" target="_blank" rel="noopener">X / Twitter</a>'; ul.insertBefore(li, ul.children[1] || null); }
  }
})();
