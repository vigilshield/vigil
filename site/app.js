// Vigil app: sign in with a browser wallet, manage agent keys and rules, release or reject held sends, read the log.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "new contract");
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : Math.floor(s / 86400) + " d ago"; };
  const VC = { allow: "v-allow", review: "v-review", block: "v-block" };
  const ST = { sent: ["sent", "v-allow"], released: ["released", "v-allow"], checked: ["checked", ""], held: ["held", "v-review"], blocked: ["blocked", "v-block"], rejected: ["rejected", "v-block"], failed: ["failed", "v-block"] };
  const EXP = "https://explorer.mainnet.chain.robinhood.com/tx/";

  async function api(path, opt = {}) {
    const r = await fetch(path, { ...opt, headers: { "content-type": "application/json", "x-vigil": "1", ...(opt.headers || {}) }, credentials: "same-origin" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "request failed (" + r.status + ")"); e.status = r.status; throw e; }
    return j;
  }

  /* ---------- sign in ---------- */
  $("connect").onclick = async () => {
    $("gerr").textContent = "";
    const eth = window.ethereum;
    if (!eth) { $("gerr").textContent = "No browser wallet found. Install one (MetaMask, Rabby…) and reload."; return; }
    try {
      $("connect").disabled = true; $("connect").textContent = "Waiting for wallet…";
      const [addr] = await eth.request({ method: "eth_requestAccounts" });
      const { message } = await api("/api/auth/nonce?address=" + addr);
      const hexMsg = "0x" + Array.from(new TextEncoder().encode(message), (b) => b.toString(16).padStart(2, "0")).join("");
      const signature = await eth.request({ method: "personal_sign", params: [hexMsg, addr] });
      await api("/api/auth/verify", { method: "POST", body: JSON.stringify({ address: addr, signature }) });
      await load();
    } catch (e) { $("gerr").textContent = e && e.code === 4001 ? "Signature cancelled." : (e && e.message) || "The wallet returned an error. Try again."; }
    finally { $("connect").disabled = false; $("connect").textContent = "Connect wallet"; }
  };
  $("logout").onclick = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    // forget everything from this session: the one-time key, errors, unsaved rule edits
    S = null; rulesDirty = false; $("newkey").innerHTML = ""; $("klabel").value = "";
    ["rerr", "herr", "kerr"].forEach((id) => ($(id).textContent = ""));
    show(false);
  };
  const show = (on) => { $("gate").hidden = on; $("dash").hidden = !on; };

  /* ---------- render ---------- */
  let S = null;
  // the rules form is filled from the server only while the owner is not editing it
  let rulesDirty = false;
  const RULE_IDS = ["rMax", "rCap", "rHold", "rUnl", "rOnly", "rList"];
  RULE_IDS.forEach((id) => $(id).addEventListener("input", () => (rulesDirty = true)));
  RULE_IDS.forEach((id) => $(id).addEventListener("change", () => (rulesDirty = true)));
  function render() {
    $("who").textContent = short(S.address);
    $("sOut").textContent = S.outflow24h + " ETH";
    $("sHeld").textContent = S.held.length;
    $("sBlocked").textContent = S.activity.filter((a) => a.status === "blocked" && Date.now() - a.at < 86400000).length;
    $("sKeys").textContent = S.keys.length;

    $("held").innerHTML = S.held.length ? S.held.map((h) => `<div class="it">
      <span class="vb v-review">held</span>
      <div><b>${esc(h.valueEth)} ETH</b> → <span class="mono">${esc(short(h.to))}</span> <span class="m">· risk ${esc(h.risk)} · ${ago(h.at)}</span></div>
      <div class="row" style="margin:0"><button class="btn btn-acc btn-xs" data-rel="${esc(h.id)}">Release</button><button class="btn btn-soft btn-xs" data-rej="${esc(h.id)}">Reject</button></div>
      <div class="rs">${h.reasons.map((r) => esc(r.text)).join("<br>")}${h.diff?.length ? `<br><span class="m">fork: ${h.diff.map((d) => (d.dir === "out" ? "−" : "+") + esc(d.amount) + " " + esc(d.symbol)).join(", ")}</span>` : ""}</div></div>`).join("")
      : `<div class="empty">Nothing waiting. Sends that need your tap show up here for 24 hours.</div>`;

    $("activity").innerHTML = S.activity.length ? S.activity.map((a) => { const [t, c] = ST[a.status] || [a.status, ""]; return `<div class="it">
      <span class="vb ${c}">${esc(t)}</span>
      <div><b class="${VC[a.verdict] || ""}">${esc(a.verdict)}</b> · ${esc(a.valueEth)} ETH → <span class="mono">${esc(short(a.to))}</span></div>
      <span class="m">${esc(a.via)} · ${ago(a.at)}</span>
      <div class="rs">${a.reasons?.length ? a.reasons.map((r) => esc(r.text)).join("<br>") : "Inside your rules."}${a.hash && (a.status === "sent" || a.status === "released") ? ` <a class="m" href="${EXP + esc(a.hash)}" target="_blank" rel="noopener">${esc(a.hash.slice(0, 12))}…</a>` : ""}${a.error ? `<br><span class="v-block">${esc(a.error)}</span>` : ""}</div></div>`; }).join("")
      : `<div class="empty">No checks yet. Connect an agent with one of your keys and every send will be logged here.</div>`;

    $("keys").innerHTML = S.keys.length ? S.keys.map((k) => `<div class="it">
      <span class="mono" style="font-size:13px">${esc(k.prefix)}…</span>
      <div>${esc(k.label)} <span class="m">· ${k.last ? "used " + ago(k.last) : "never used"}</span></div>
      <button class="btn btn-soft btn-xs" data-rev="${esc(k.id)}">Revoke</button></div>`).join("")
      : `<div class="empty">No keys yet. Make one for each agent.</div>`;

    const editing = RULE_IDS.some((id) => document.activeElement === $(id));
    if (rulesDirty || editing) return;
    const r = S.rules;
    $("rMax").value = r.maxPerTxEth; $("rCap").value = r.dailyCapEth; $("rHold").value = r.holdNewContractsHours;
    $("rUnl").checked = !!r.blockUnlimited; $("rOnly").checked = !!r.allowlistOnly; $("rList").value = (r.allowlist || []).join("\n");
  }
  async function load() {
    try { S = await api("/api/app/state"); show(true); render(); }
    catch (e) { if (e.status === 401) show(false); else $("gerr").textContent = e.message; }
  }

  /* ---------- actions ---------- */
  document.addEventListener("click", async (ev) => {
    const t = ev.target.closest("button"); if (!t) return;
    try {
      if (t.dataset.rel) { t.disabled = true; const r = await api(`/api/app/held/${encodeURIComponent(t.dataset.rel)}/release`, { method: "POST" }); if (!r.ok) alertBox(r.error || "Release failed.", "herr"); await load(); }
      else if (t.dataset.rej) { t.disabled = true; await api(`/api/app/held/${encodeURIComponent(t.dataset.rej)}/reject`, { method: "POST" }); await load(); }
      else if (t.dataset.rev) { if (t.textContent !== "Sure?") { t.textContent = "Sure?"; setTimeout(() => (t.textContent = "Revoke"), 2500); return; } await api(`/api/app/keys/${encodeURIComponent(t.dataset.rev)}`, { method: "DELETE" }); await load(); }
    } catch (e) { alertBox(e.message, t.dataset.rev ? "kerr" : t.dataset.rel || t.dataset.rej ? "herr" : "rerr"); t.disabled = false; }
  });
  const alertBox = (m, where = "rerr") => { const el = $(where); el.textContent = m || "Something went wrong."; clearTimeout(el.__t); el.__t = setTimeout(() => (el.textContent = ""), 6000); };
  $("mkkey").onclick = async () => {
    try {
      const k = await api("/api/app/keys", { method: "POST", body: JSON.stringify({ label: $("klabel").value.trim() || "agent" }) });
      $("klabel").value = "";
      $("newkey").innerHTML = `<div class="newkey"><b>Copy this key now.</b> It is shown once; Vigil keeps only a hash.<code id="nk">${esc(k.key)}</code><button class="btn btn-soft btn-xs" id="cpk">Copy</button></div>`;
      $("cpk").onclick = () => navigator.clipboard.writeText(k.key).then(() => ($("cpk").textContent = "Copied"));
      await load();
    } catch (e) { alertBox(e.message, "kerr"); }
  };
  $("save").onclick = async () => {
    $("rerr").textContent = "";
    const list = $("rList").value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    const bad = list.find((a) => !/^0x[0-9a-fA-F]{40}$/.test(a));
    if (bad) { $("rerr").textContent = "Not an address: " + bad; return; }
    // validate here so a typo never silently turns a protection off
    const ETH = /^\d+(\.\d{1,18})?$/;
    const max = $("rMax").value.trim(), cap = $("rCap").value.trim(), hold = $("rHold").value.trim();
    if (!ETH.test(max)) { $("rerr").textContent = "Per-send cap: enter an ETH amount like 0.5 (0 turns it off)."; $("rMax").focus(); return; }
    if (!ETH.test(cap)) { $("rerr").textContent = "Daily cap: enter an ETH amount like 2.5 (0 turns it off)."; $("rCap").focus(); return; }
    if (!/^\d{1,4}$/.test(hold) || +hold > 8760) { $("rerr").textContent = "Hold young contracts: whole hours from 0 to 8760 (0 turns it off)."; $("rHold").focus(); return; }
    const prev = (S && S.rules) || {};
    const off = [];
    if (+max === 0 && +prev.maxPerTxEth !== 0) off.push("the per-send cap");
    if (+cap === 0 && +prev.dailyCapEth !== 0) off.push("the daily cap");
    if (+hold === 0 && +prev.holdNewContractsHours !== 0) off.push("the young-contract hold");
    if (off.length && !window.confirm("Turn off " + off.join(" and ") + "? Your agent will no longer be stopped by it.")) return;
    try {
      await api("/api/app/rules", { method: "PUT", body: JSON.stringify({ maxPerTxEth: max, dailyCapEth: cap, holdNewContractsHours: +hold, blockUnlimited: $("rUnl").checked, allowlistOnly: $("rOnly").checked, allowlist: list }) });
      rulesDirty = false;
      $("rerr").innerHTML = '<span style="color:#5fd38d">Saved.</span>'; setTimeout(() => ($("rerr").textContent = ""), 2500);
      await load();
    } catch (e) { $("rerr").textContent = e.message; }
  };
  setInterval(() => { if (!$("dash").hidden && !document.hidden) load(); }, 15000);
  load();
})();
