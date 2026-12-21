# Builds the sub-pages (docs, guides, security, terms, privacy, app shell) into site/ with the shared header and footer.
# Run: py -3.13 pages/build.py   (Python 3.12 or newer; writes into site/)
import os, re, html
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
V = "22"
O = "https://vigilshield.xyz"
GH = "https://github.com/vigilshield/vigil"
XURL = "https://x.com/VigilOnRH"
X_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"/></svg>'
GH_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg>'
MENU_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'

def page(slug, title, desc, body, active="", extra_head="", scripts=("page.js",)):
    links = [("/#how", "How It Works", ""), ("/#scan", "Approval Scan", ""), ("docs.html", "Docs", "docs"), ("learn.html", "Guides", "learn")]
    ON = ' class="on"'
    nav = "".join(f'<a href="{h}"{ON if a and a == active else ""}>{t}</a>' for h, t, a in links)
    sc = "".join(f'<script src="{s}?v={V}"></script>' for s in scripts)
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}" />
<meta name="theme-color" content="#0a0706" />
<meta property="og:title" content="{html.escape(title)}" />
<meta property="og:description" content="{html.escape(desc)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="{O}/{slug}" />
<meta property="og:image" content="{O}/img/og.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:image" content="{O}/img/og.jpg" />
<link rel="canonical" href="{O}/{slug}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:site" content="@VigilOnRH" />
<link rel="icon" href="img/logo-32.png" type="image/png" sizes="32x32" />
<link rel="apple-touch-icon" href="img/logo-180.png" />
<link rel="preload" href="fonts/Inter-400.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="fonts.css?v={V}" />
<link rel="stylesheet" href="vigil.css?v={V}" />
<link rel="stylesheet" href="page.css?v={V}" />
{extra_head}</head>
<body>
<header class="nav stuck" id="nav">
  <div class="wrap">
    <a class="brand" href="/"><img src="img/logo-256.png" alt="" />vigil</a>
    <nav class="nav-links">{nav}</nav>
    <div class="nav-cta">
      <a class="btn btn-soft btn-sm gh" href="{XURL}" target="_blank" rel="noopener" aria-label="Vigil on X">{X_SVG}</a>
      <a class="btn btn-soft btn-sm gh" href="{GH}" target="_blank" rel="noopener" aria-label="Vigil on GitHub">{GH_SVG}</a>
      <a class="btn btn-soft btn-sm" href="docs.html#quickstart"><span class="mono" style="font-size:12px">&gt;_</span> Get the endpoint</a>
      <a class="btn btn-acc btn-sm" href="/app">Open App</a>
    </div>
    <button class="burger" id="burger" aria-label="Menu" aria-controls="mnav" aria-expanded="false">{MENU_SVG}</button>
  </div>
</header>
<div class="mnav" id="mnav">
  <a href="/#how">How it works</a><a href="/#scan">Approval scan</a><a href="docs.html">Docs</a><a href="learn.html">Guides</a><a href="{XURL}" target="_blank" rel="noopener">X</a><a href="{GH}" target="_blank" rel="noopener">GitHub</a>
  <a class="btn btn-dark btn-lg" href="/app">Open App</a>
</div>
{body}
<footer>
  <div class="wrap">
    <div class="ft">
      <div><a class="brand" href="/"><img src="img/logo-256.png" alt="" />vigil</a><p>A pre-sign guard between your AI agent and Robinhood Chain. Every trade rehearsed before you sign.</p></div>
      <div><h6>PRODUCT</h6><ul><li><a href="/app">Open app</a></li><li><a href="/#scan">Approval scan</a></li><li><a href="/#guard">Live guard</a></li><li><a href="/#roadmap">Roadmap</a></li></ul></div>
      <div><h6>DEVELOPERS</h6><ul><li><a href="docs.html">Docs</a></li><li><a href="docs.html#mcp">MCP quickstart</a></li><li><a href="docs.html#rpc">RPC proxy</a></li><li><a href="docs.html#rest">REST API</a></li></ul></div>
      <div><h6>RESOURCES</h6><ul><li><a href="{GH}" target="_blank" rel="noopener">GitHub</a></li><li><a href="{XURL}" target="_blank" rel="noopener">X / Twitter</a></li><li><a href="learn.html">Guides</a></li><li><a href="security.html">Security</a></li><li><a href="terms.html">Terms</a></li><li><a href="privacy.html">Privacy</a></li></ul></div>
    </div>
    <div class="fb"><span>© 2026 Vigil · <a href="{O}/">vigilshield.xyz</a> · Not affiliated with Robinhood Markets, Inc.</span><span>Simulation lowers risk; it cannot remove it.</span></div>
  </div>
</footer>
{sc}
</body>
</html>
'''

def code(lang, src):
    return f'<pre><code class="{lang}">{html.escape(src.strip(chr(10)))}</code></pre>'

def doc_page(slug, title, desc, eyebrow, h1, lead, toc, sections, active=""):
    t = "".join((f'<h6>{x[1:]}</h6>' if x.startswith("#") else f'<a href="#{x.split("|")[0]}">{x.split("|")[1]}</a>') for x in toc)
    body = f'''<section class="ph"><div class="wrap"><span class="eyebrow">{eyebrow}</span><h1>{h1}</h1><p>{lead}</p></div></section>
<div class="wrap doc"><aside class="toc">{t}</aside><article class="prose">{sections}</article></div>'''
    return page(slug, title, desc, body, active)

# ---------------- docs ----------------
DOCS = f'''
<section id="quickstart"><h2>Quickstart</h2>
<p>Vigil sits between your agent and Robinhood Chain (chain id <code>4663</code>). Your agent keeps signing with its own key; Vigil decides whether a signed send reaches the chain. Three steps:</p>
<ol>
<li><strong>Sign in</strong> at <a href="/app">/app</a> with the wallet that owns the agent. It is a free signature, not a transaction.</li>
<li><strong>Create a key</strong> (<code>vgl_…</code>) and set your rules: per-send cap, daily cap, allowlist, holds.</li>
<li><strong>Point your agent at Vigil</strong> through MCP, the RPC proxy or REST. All three use the same key and the same rules.</li>
</ol>
<div class="note"><b>The key is shown once.</b> Vigil stores only a hash of it. Lost it? Revoke it in the app and make a new one.</div>
<table><tr><th>Way in</th><th>Endpoint</th><th>Best for</th></tr>
<tr><td>MCP</td><td><code>{O}/api/mcp</code></td><td>Claude Code, Claude Desktop, Cursor and other MCP clients</td></tr>
<tr><td>RPC proxy</td><td><code>{O}/api/rpc/vgl_…</code></td><td>Bots on viem, ethers or web3.py: change one URL</td></tr>
<tr><td>REST</td><td><code>{O}/api/v1/…</code></td><td>Anything that can send HTTP</td></tr></table>
</section>

<section id="verdicts"><h2>Verdicts</h2>
<p>Every check replays the transaction on a fork of the current head block with <code>eth_simulateV1</code>, reads the asset moves and approvals it would make, and compares them with your rules. The result is one of three verdicts:</p>
<table><tr><th>Verdict</th><th>What happens to a send</th></tr>
<tr><td><b class="v-allow">allow</b></td><td>Broadcast right away. You get the transaction hash.</td></tr>
<tr><td><b class="v-review">review</b></td><td>Held for 24 hours. You release or reject it in the app. Nothing is broadcast until you do.</td></tr>
<tr><td><b class="v-block">block</b></td><td>Refused. The reasons are returned and logged.</td></tr></table>
<h3>What triggers what</h3>
<table><tr><th>Finding</th><th>Verdict</th></tr>
<tr><td>Approval to a plain wallet (not a contract)</td><td class="v-block">block</td></tr>
<tr><td>Unlimited or operator-wide approval, with "block unlimited approvals" on and the spender not on your allowlist</td><td class="v-block">block</td></tr>
<tr><td>The call reverts on the fork</td><td class="v-block">block</td></tr>
<tr><td>The send would take the last 24 h of outflow past your daily cap</td><td class="v-block">block</td></tr>
<tr><td>Unlimited approval with the block rule off</td><td class="v-review">review</td></tr>
<tr><td>ETH out above your per-send cap</td><td class="v-review">review</td></tr>
<tr><td>Target contract younger than your hold window (see the note on contract age below)</td><td class="v-review">review</td></tr>
<tr><td>Assets leave through a contract and nothing comes back, or they end up in a plain wallet</td><td class="v-review">review</td></tr>
<tr><td>Target not on your allowlist, with "allowlist only" on</td><td class="v-review">review</td></tr>
<tr><td>The wallet cannot cover the value</td><td class="v-review">review</td></tr></table>
<p>The risk score (0–99) adds up the weight of each finding. It is a quick signal for your agent; the verdict is what Vigil acts on.</p>
<div class="note warn"><b>Outflow counts ETH.</b> Per-send and daily caps measure native ETH leaving the wallet. Token transfers are shown in the balance change and checked for approvals and destinations, but they do not count toward the ETH caps yet.</div>
</section>

<section id="mcp"><h2>MCP</h2>
<p>Vigil is a remote MCP server over streamable HTTP. Add it once and your agent gets seven tools.</p>
<h3>Claude Code</h3>
{code("shell", f'claude mcp add --transport http vigil {O}/api/mcp \\\n  --header "Authorization: Bearer vgl_YOUR_KEY"')}
<h3>Cursor, Claude Desktop and other clients</h3>
{code("json", '{\n  "mcpServers": {\n    "vigil": {\n      "url": "' + O + '/api/mcp",\n      "headers": { "Authorization": "Bearer vgl_YOUR_KEY" }\n    }\n  }\n}')}
<h3>Tools</h3>
<table><tr><th>Tool</th><th>What it does</th></tr>
<tr><td><code>simulate_tx</code></td><td>Replay an unsigned transaction and return verdict, risk, balance changes, approvals and reasons. Call it before signing.</td></tr>
<tr><td><code>submit_signed_tx</code></td><td>Hand over signed bytes. Allowed sends are broadcast; others are held or blocked.</td></tr>
<tr><td><code>check_approvals</code></td><td>List an address's open token approvals.</td></tr>
<tr><td><code>get_rules</code></td><td>Read the owner's rules for this key.</td></tr>
<tr><td><code>get_activity</code></td><td>Recent checks and sends with verdicts.</td></tr>
<tr><td><code>risk_score</code></td><td>Verdict, score and top three reasons, without the full diff.</td></tr>
<tr><td><code>explain_verdict</code></td><td>A plain-words explanation of an earlier verdict by its activity id.</td></tr></table>
<p><code>simulate_tx</code> and <code>risk_score</code> take <code>from</code>, <code>to</code>, <code>value_eth</code> (a string such as <code>"0.1"</code>) and <code>data</code>.</p>
</section>

<section id="rpc"><h2>RPC proxy</h2>
<p>Swap your RPC URL for <code>{O}/api/rpc/vgl_YOUR_KEY</code>. Reads (<code>eth_call</code>, <code>eth_getBalance</code>, <code>eth_estimateGas</code>, receipts and so on) pass straight through; <code>eth_getLogs</code> passes for ranges up to 10,000 blocks (or one <code>blockHash</code>). Every <code>eth_sendRawTransaction</code> is decoded, the signer is recovered, and the send is checked before anything is broadcast.</p>
{code("ts", f'import {{ createWalletClient, http }} from "viem";\n\nconst wallet = createWalletClient({{\n  account,\n  chain: robinhoodChain, // id 4663\n  transport: http("{O}/api/rpc/vgl_YOUR_KEY"),\n}});')}
{code("python", f'from web3 import Web3\n\nw3 = Web3(Web3.HTTPProvider("{O}/api/rpc/vgl_YOUR_KEY"))\ntx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)')}
<h3>When a send is held or blocked</h3>
<p>You get JSON-RPC error <code>-32003</code> with the verdict and reasons in <code>data</code>:</p>
{code("json", '{\n  "jsonrpc": "2.0", "id": 1,\n  "error": {\n    "code": -32003,\n    "message": "blocked by vigil",\n    "data": {\n      "verdict": "block",\n      "risk": 55,\n      "reasons": ["Approves unlimited USDG to a plain wallet (0xad50…33db). That is how drainers work."],\n      "id": "m6rQo3BY"\n    }\n  }\n}')}
<p><code>message</code> is <code>"held by vigil"</code> for a review. The <code>id</code> matches the row in your activity log.</p>
<div class="note"><b>Vigil never signs.</b> <code>eth_sendTransaction</code>, <code>eth_sign</code>, <code>eth_signTypedData*</code> and <code>personal_*</code> are refused. Sign locally and send raw bytes. Transactions signed for another chain id are rejected.</div>
</section>

<section id="rest"><h2>REST API</h2>
<p>Send <code>Authorization: Bearer vgl_YOUR_KEY</code> on every call. The limit is 120 calls a minute per key.</p>
<h3>POST /api/v1/check</h3>
<p>Check an unsigned transaction. Nothing is broadcast.</p>
{code("shell", f'curl -X POST {O}/api/v1/check \\\n  -H "Authorization: Bearer vgl_YOUR_KEY" \\\n  -H "content-type: application/json" \\\n  -d \'{{"from":"0xYourAgent","to":"0xRouter","value_eth":"0.01","data":"0x…"}}\'')}
{code("json", '{\n  "id": "Qy3T7c",\n  "verdict": "review",\n  "risk": 25,\n  "reasons": [{ "level": "review", "text": "1.5 ETH is over your 1 ETH per-send cap." }],\n  "diff": [{ "dir": "out", "symbol": "ETH", "amount": "1.5", "asset": "0xeeee…eeee" }],\n  "approvals": [],\n  "outWei": "1500000000000000000",\n  "simulated": { "block": 143066542, "status": "success", "gasUsed": 21000 }\n}')}
<p>Use <code>value</code> (wei, as a string) instead of <code>value_eth</code> if you prefer.</p>
<h3>POST /api/v1/submit</h3>
<p>Body <code>{{"raw":"0x…"}}</code>, the signed transaction. The response has <code>status</code>: <code>sent</code> (with <code>hash</code>), <code>held</code>, <code>blocked</code>, <code>failed</code> or <code>invalid</code>, plus the full <code>check</code>.</p>
<h3>GET /api/v1/activity?limit=50</h3>
<p>The latest checks and sends for this key's owner, newest first.</p>
</section>

<section id="rules"><h2>Rules</h2>
<p>Rules belong to the owner wallet and apply to every key it makes. Only the owner can change them, from the app. An agent can read them (<code>get_rules</code>) but has no way to raise them.</p>
<table><tr><th>Rule</th><th>Default</th></tr>
<tr><td>Per-send cap (ETH)</td><td><code>1</code></td></tr>
<tr><td>Daily cap, rolling 24 h (ETH)</td><td><code>2.5</code></td></tr>
<tr><td>Block unlimited approvals</td><td>on</td></tr>
<tr><td>Hold contracts younger than (hours)</td><td><code>24</code>, see the note on contract age</td></tr>
<tr><td>Allowlist only</td><td>off</td></tr>
<tr><td>Allowlist</td><td>empty: routers and contracts you trust, exempt from the unlimited-approval block</td></tr></table>
<p><strong>Note on contract age.</strong> The public Robinhood Chain RPC keeps chain state for only about the last ten minutes, and it has no trace methods. On it, Vigil can date a contract only when it was deployed inside that window: a contract deployed minutes ago is held, but one deployed a few hours ago reads as "older than the RPC can see" and is not held for its age. The other checks still apply to it. Point <code>RPC_URL</code> at an archive node and the full hold window works.</p>
<p>Set a cap to <code>0</code> to turn it off.</p>
</section>

<section id="limits"><h2>Limits and honest caveats</h2>
<ul>
<li>A simulation shows what a transaction does against the head block. State can change between the check and inclusion; a price can move or a pool can drain.</li>
<li>Vigil reads behaviour, not intent. A malicious contract that behaves well on the fork and badly later will not be caught by one replay.</li>
<li>Held sends are kept for 24 hours. A held send uses its nonce, so later sends from the same wallet wait behind it until you release or reject it. After a reject that nonce is still unused: have the agent re-sign a transaction with the same nonce (or a zero-value self-send) to unblock the wallet.</li>
<li>The service is in beta and free. There is no SLA yet.</li>
</ul>
<p>The engine is open source: <a href="{GH}" target="_blank" rel="noopener">github.com/vigilshield/vigil</a>.</p>
</section>
'''

DOCS_TOC = ["#START", "quickstart|Quickstart", "verdicts|Verdicts", "#CONNECT", "mcp|MCP", "rpc|RPC proxy", "rest|REST API", "#CONTROL", "rules|Rules", "limits|Limits"]

# ---------------- learn ----------------
LEARN = f'''
<section id="agents"><h2>Giving an AI agent a wallet, safely</h2>
<p>An agent that can trade needs a key that can sign. That key is the whole risk: a prompt injection in a token name, a wrong router address, or a hallucinated amount, and the agent signs it in a millisecond.</p>
<h3>The setup we recommend</h3>
<ol>
<li><strong>Use a separate hot wallet for the agent.</strong> Fund it with what you are willing to lose in a bad day, not your savings.</li>
<li><strong>Route its sends through Vigil</strong> so every transaction is replayed before it lands.</li>
<li><strong>Set caps lower than you think.</strong> Start with a per-send cap near your typical trade size and a daily cap a few times that. Raise them when you trust the bot.</li>
<li><strong>Allowlist the routers you actually use</strong> and leave "block unlimited approvals" on. The agent then can approve exact amounts to known venues, and nothing else.</li>
<li><strong>Read the held queue.</strong> A held send is a question, not an error.</li>
</ol>
</section>

<section id="approvals"><h2>Token approvals, explained</h2>
<p>Before a contract can move your tokens it needs an <strong>approval</strong>: a line on the token contract that says "this spender may move up to N of my tokens". Swaps, lending and bridges all ask for one.</p>
<p>Many apps ask for an <strong>unlimited</strong> approval so you never have to approve again. That convenience lasts forever: if the spender is ever exploited, or was malicious from the start, it can take every token of that type you will ever hold, without asking.</p>
<h3>Good habits</h3>
<ul>
<li>Approve exact amounts when you can.</li>
<li>Never approve a plain wallet address. Real protocols are contracts.</li>
<li>Check your open approvals now and then with the free <a href="/#scan">approval scan</a>, and revoke the ones you no longer use.</li>
</ul>
</section>

<section id="drainers"><h2>How drainers work</h2>
<p>A drainer rarely steals with a transfer you can see. It asks you, or your agent, to sign something that looks routine:</p>
<ul>
<li><strong>An approval to a wallet.</strong> "Approve" to an address that is not a contract. A moment later that address calls <code>transferFrom</code> and empties the token.</li>
<li><strong>setApprovalForAll</strong> on an NFT collection, handing over every item at once.</li>
<li><strong>A "claim" or "mint" call</strong> that actually routes your assets to the attacker and gives nothing back.</li>
<li><strong>A fresh contract</strong> deployed minutes ago, with a name and a front-end copied from a real project.</li>
</ul>
<p>Each of these leaves a trace on a fork: an approval event to a non-contract, assets leaving with nothing coming back, or a target with no history. That is exactly what Vigil reads, and why those findings are blocked or held.</p>
</section>

<section id="revoke"><h2>Revoking an approval</h2>
<p>Revoking means setting the allowance back to zero. It is an ordinary transaction from the wallet that gave the approval:</p>
<ol>
<li>Run the <a href="/#scan">approval scan</a> on your address and note the token and spender.</li>
<li>On the token contract, call <code>approve(spender, 0)</code>. For NFT collections, call <code>setApprovalForAll(operator, false)</code>.</li>
<li>Do it from the wallet itself, through a block explorer's write tab or a revoke tool you trust. It costs a little gas.</li>
</ol>
<div class="note warn"><b>Watch out for fake revoke sites.</b> A revoke transaction never sends tokens and never asks for a new approval. If a "revoke" page asks for either, close it.</div>
</section>
'''
LEARN_TOC = ["#GUIDES", "agents|Agent wallets", "approvals|Approvals", "drainers|Drainers", "revoke|Revoking"]

# ---------------- security ----------------
SECURITY = f'''
<section id="model"><h2>What Vigil can and cannot do</h2>
<ul>
<li><strong>It never holds keys.</strong> There is no field anywhere that takes a private key or a seed phrase. Agents sign locally.</li>
<li><strong>It cannot move funds.</strong> It can only pass a signed transaction on to the chain, or decline to. The worst a failure of Vigil can do is let through a send your agent already signed, or hold one back.</li>
<li><strong>It never signs.</strong> Signing methods are refused on the RPC proxy.</li>
<li><strong>Sign-in is a message signature</strong> (EIP-4361 style), free and unable to move funds. The session is an HttpOnly, SameSite=Strict cookie that lasts 7 days.</li>
</ul>
</section>
<section id="data"><h2>Keys and data</h2>
<ul>
<li>API keys are random 24-byte values. Only a SHA-256 hash is stored; the key is shown once.</li>
<li>Held sends keep the signed bytes for up to 24 hours so you can release them, then they are dropped.</li>
<li>The activity log keeps the last 500 entries per owner.</li>
<li>Owner actions need the session cookie and a custom request header, which blocks cross-site form posts.</li>
</ul>
</section>
<section id="infra"><h2>Infrastructure</h2>
<ul>
<li>TLS everywhere, HSTS and a strict content security policy on the site.</li>
<li>Rate limits on every public route.</li>
<li>The firewall engine is small and dependency-free: plain Node.js with no third-party packages, so there is no package supply chain to poison there. The separate owner panel for the token settings uses ethers.js, pinned to an exact version.</li>
<li>All of it is open source at <a href="{GH}" target="_blank" rel="noopener">github.com/vigilshield/vigil</a>.</li>
</ul>
</section>
<section id="report"><h2>Reporting a vulnerability</h2>
<p>Found a way to get a dangerous send past the guard, read another owner's data, or break sign-in? Please open a private security advisory on <a href="{GH}/security/advisories/new" target="_blank" rel="noopener">GitHub</a> rather than a public issue. Include steps to reproduce. We will reply, fix, and credit you if you want.</p>
<p>Please do not test against other people's wallets or flood the public endpoints.</p>
</section>
'''
SEC_TOC = ["#SECURITY", "model|Trust model", "data|Keys and data", "infra|Infrastructure", "report|Report a bug"]

TERMS = f'''
<section id="service"><h2>The service</h2>
<p>Vigil ("we") runs a transaction-checking service for Robinhood Chain at vigilshield.xyz: a website, an approval scan, and a firewall that simulates transactions and forwards, holds or refuses them according to rules you set. By using it you agree to these terms.</p>
</section>
<section id="nofin"><h2>No custody, no advice</h2>
<p>We never hold your keys or your funds and cannot move them. Nothing on this site is financial, investment or legal advice. $VIGIL is a community token with no promise of value, return or utility beyond what is described on the site.</p>
</section>
<section id="risk"><h2>Risk is yours</h2>
<p>A simulation shows what a transaction does against one block. It cannot see the future, and it can be wrong. Vigil lowers risk; it does not remove it. You stay responsible for what your wallets and agents sign and send. A held send may miss a market move; a passed send may still lose money.</p>
<p>The service is provided "as is", in beta, without warranties of any kind, and may change, pause or stop at any time. To the fullest extent the law allows, we are not liable for losses arising from its use, its unavailability, or its verdicts.</p>
</section>
<section id="use"><h2>Fair use</h2>
<p>Don't use Vigil to attack, overload or probe other people's wallets, contracts or the service itself. Don't try to read another owner's data. We may revoke keys that abuse the service.</p>
</section>
<section id="changes"><h2>Changes</h2>
<p>We may update these terms. The date below shows the latest version. Using the service after a change means you accept it.</p>
<p class="upd">Last updated: 21 December 2026</p>
</section>
'''
TERMS_TOC = ["#TERMS", "service|The service", "nofin|No custody, no advice", "risk|Risk", "use|Fair use", "changes|Changes"]

PRIVACY = f'''
<section id="what"><h2>What we keep</h2>
<ul>
<li><strong>Your wallet address</strong>, when you sign in to the app.</li>
<li><strong>Your rules and a hash of each API key.</strong> Never the key itself.</li>
<li><strong>Activity</strong>: the transactions your keys check or send (addresses, amounts, verdicts, reasons), the last 500 per owner.</li>
<li><strong>Held sends</strong>: the signed bytes, for up to 24 hours.</li>
<li><strong>Approval scan totals</strong>: for the public counters on the home page, each scanned address is kept only as a salted one-way hash with its number of open and risky approvals, so we can count distinct wallets. The address itself is not stored; scan results are cached in memory for one minute.</li>
<li><strong>A session cookie</strong> (<code>vgs</code>), only after you sign in. No tracking or advertising cookies.</li>
</ul>
<p>Transactions are public on the chain anyway; the log exists so you can see what your agent did.</p>
</section>
<section id="not"><h2>What we don't do</h2>
<ul>
<li>No analytics scripts, no ad networks, no fingerprinting.</li>
<li>We don't sell or share your data.</li>
<li>We don't ask for email, name or ID.</li>
</ul>
</section>
<section id="logs"><h2>Server logs</h2>
<p>Our web server keeps standard access logs (IP address, time, requested path) for a short time to fight abuse and fix errors. Rate limits use your IP address in memory.</p>
</section>
<section id="delete"><h2>Deleting your data</h2>
<p>Revoking every key stops all new activity. To delete your rules and log, open a request on <a href="{GH}/issues" target="_blank" rel="noopener">GitHub</a> and sign a message from the owner wallet to prove it is yours.</p>
<p class="upd">Last updated: 21 December 2026</p>
</section>
'''
PRIV_TOC = ["#PRIVACY", "what|What we keep", "not|What we don't do", "logs|Server logs", "delete|Deleting data"]

APP = '''<main class="wrap app" id="app">
  <div class="app-gate" id="gate">
    <img src="img/logo-256.png" alt="" />
    <h1>Guard your agent</h1>
    <p>Sign in with the wallet that owns your AI agent. You will sign a free message; it cannot move funds.</p>
    <button class="btn btn-acc btn-lg" id="connect">Connect wallet</button>
    <div class="err" id="gerr"></div>
    <small>Works with regular (EOA) browser wallets: MetaMask, Rabby, Coinbase Wallet extension. Smart-contract wallets are not supported yet. Vigil never asks for a key or seed phrase.</small>
  </div>
  <div id="dash" hidden>
    <div class="ahead"><h1>Dashboard</h1><span class="addr" id="who"></span><button class="btn btn-soft btn-sm" id="logout">Sign out</button></div>
    <div class="astats">
      <div class="ast"><span class="label">ETH out, 24 h</span><b id="sOut">0</b></div>
      <div class="ast"><span class="label">Held</span><b id="sHeld">0</b></div>
      <div class="ast"><span class="label">Blocked</span><b id="sBlocked">0</b></div>
      <div class="ast"><span class="label">Keys</span><b id="sKeys">0</b></div>
    </div>
    <div class="grid2">
      <div>
        <div class="panel"><h2>Held for you <span class="label">release or reject</span></h2><div class="err perr" id="herr" role="status" style="margin:0"></div><div class="list" id="held"></div></div>
        <div class="panel"><h2>Activity <span class="label">newest first</span></h2><div class="list act" id="activity"></div></div>
      </div>
      <div>
        <div class="panel"><h2>Agent keys</h2>
          <div class="list" id="keys"></div>
          <div class="row"><input class="in" id="klabel" aria-label="Key label" placeholder="label, e.g. trading-bot" maxlength="40" style="flex:1" /><button class="btn btn-acc btn-sm" id="mkkey">New key</button></div>
          <div class="err perr" id="kerr" role="status" style="margin:0"></div>
          <div id="newkey"></div>
        </div>
        <div class="panel"><h2>Rules</h2>
          <div class="f"><div>Per-send cap<small>ETH; above this a send is held. 0 = off</small></div><input class="in" id="rMax" inputmode="decimal" aria-label="Per-send cap in ETH" /></div>
          <div class="f"><div>Daily cap<small>ETH out in a rolling 24 h; past it, blocked</small></div><input class="in" id="rCap" inputmode="decimal" aria-label="Daily cap in ETH" /></div>
          <div class="f"><div>Hold young contracts<small>hours since deploy; 0 = off</small></div><input class="in" id="rHold" inputmode="numeric" aria-label="Hold young contracts, hours" /></div>
          <div class="f"><div>Block unlimited approvals<small>allowlisted spenders are exempt</small></div><label class="tg"><input type="checkbox" id="rUnl" aria-label="Block unlimited approvals" /><span></span></label></div>
          <div class="f"><div>Allowlist only<small>hold anything sent to a target not listed</small></div><label class="tg"><input type="checkbox" id="rOnly" aria-label="Allowlist only" /><span></span></label></div>
          <div style="margin-top:10px"><span class="label">Allowlist</span><textarea class="in" id="rList" aria-label="Allowlist, one address per line" placeholder="one address per line" style="margin-top:8px"></textarea></div>
          <div class="row"><button class="btn btn-acc btn-sm" id="save">Save rules</button><span class="err" id="rerr" role="status" style="margin:0"></span></div>
        </div>
        <div class="panel"><h2>Connect your agent</h2><p style="color:var(--body);font-size:14px;line-height:1.6">Use your key with MCP, the RPC proxy or REST. Copy-paste setup is in the <a href="docs.html#quickstart" style="color:var(--accent-2)">docs</a>.</p></div>
      </div>
    </div>
  </div>
</main>'''

def write(name, s):
    with open(os.path.join(SITE, name), "w", encoding="utf-8", newline="\n") as f: f.write(s)

write("docs.html", doc_page("docs.html", "Docs · Vigil", "Connect an AI agent to Vigil with MCP, an RPC URL or REST. Verdicts, rules, error codes.", "Docs", "Put a dry run in front of <span class=\"g\">every send</span>", "One key, three ways in. Your agent keeps its own key and signs as usual; Vigil decides what reaches Robinhood Chain.", DOCS_TOC, DOCS, "docs"))
write("learn.html", doc_page("learn.html", "Guides · Vigil", "Agent wallets, token approvals, how drainers work, and how to revoke an approval.", "Guides", "Know what you <span class=\"g\">are signing</span>", "Short guides on the risks behind AI trading agents and onchain approvals, and how to close them.", LEARN_TOC, LEARN, "learn"))
write("security.html", doc_page("security.html", "Security · Vigil", "Vigil's trust model: no keys, no custody, no signing. How keys and data are stored, and how to report a vulnerability.", "Security", "A guard that <span class=\"g\">can't touch your funds</span>", "Vigil only decides whether a send your agent already signed reaches the chain. Here is exactly what it holds and what it can't do.", SEC_TOC, SECURITY))
write("terms.html", doc_page("terms.html", "Terms · Vigil", "Terms of use for Vigil.", "Legal", "Terms of use", "Plain terms for a beta service. Please read the risk section.", TERMS_TOC, TERMS))
write("privacy.html", doc_page("privacy.html", "Privacy · Vigil", "What Vigil stores and what it doesn't.", "Legal", "Privacy", "Short version: your address, your rules, your log. No trackers.", PRIV_TOC, PRIVACY))
write("app.html", page("app", "App · Vigil", "Sign in, create agent keys, set spending rules, and release or reject held sends.", APP, scripts=("page.js", "app.js")))
print("pages built")
