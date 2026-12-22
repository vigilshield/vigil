<p align="center"><img src=".github/media/banner.png" alt="Vigil: a transaction firewall for AI agents on Robinhood Chain" width="100%"></p>

<p align="center">
  <a href="https://vigilshield.xyz"><img src="https://img.shields.io/badge/site-vigilshield.xyz-FF5A1F?style=flat-square" alt="site"></a>
  <a href="https://vigilshield.xyz/docs.html"><img src="https://img.shields.io/badge/docs-read-FFC247?style=flat-square" alt="docs"></a>
  <a href="https://x.com/VigilOnRH"><img src="https://img.shields.io/badge/X-@VigilOnRH-000000?style=flat-square&logo=x" alt="X"></a>
  <img src="https://img.shields.io/badge/status-beta-FFC247?style=flat-square" alt="beta">
  <img src="https://img.shields.io/badge/chain-Robinhood%20Chain%204663-1a1210?style=flat-square" alt="Robinhood Chain">
  <img src="https://img.shields.io/badge/dependencies-0-1a1210?style=flat-square" alt="zero dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1a1210?style=flat-square" alt="MIT"></a>
</p>

<h1><img src=".github/media/logo.png" alt="" width="40" align="center">&nbsp;Vigil</h1>

A pre-sign firewall between an AI agent and Robinhood Chain (chain 4663). Every send the agent makes is
replayed on a fork of the live chain first, then **allowed**, **held for you**, or **blocked**, with the reason in plain words.

- **Live:** https://vigilshield.xyz · **App:** https://vigilshield.xyz/app · **Docs:** https://vigilshield.xyz/docs.html · **X:** https://x.com/VigilOnRH
- **Status:** beta, free while in beta. Site, approval scan and firewall v1 are running: fork simulation (`eth_simulateV1`),
  verdicts, owner rules, held sends (24 h), activity log, MCP server, RPC proxy and REST API, and the app
  (sign in with a wallet signature, agent keys, rules, held queue).

<p align="center"><img src=".github/media/home.jpg" alt="Vigil homepage" width="49%"> <img src=".github/media/guard.jpg" alt="Dry run panel" width="49%"></p>

## What it stops today

| Finding | Verdict |
|---|---|
| Approval to a plain wallet (the usual drainer pattern) | block |
| Unlimited (`MAX`) approval | block (default rule; can be relaxed to a hold) |
| Send that reverts on the fork | block, before gas is spent |
| Send that would break your daily ETH cap | block |
| Send over your per-send ETH cap | held for your tap |
| Assets routed to a plain wallet through a contract call | held for your tap |
| Assets leave and nothing comes back | held for your tap |
| Target contract younger than your hold window (24 h default)* | held for your tap |
| Target or token recipient not on your allowlist (allowlist-only mode) | held for your tap |
| Token transfer (ERC-20, ERC-721, ERC-1155) to a plain wallet not on your allowlist | held for your tap |
| Approval covering your whole balance of that token | held for your tap |
| Spender contract younger than your hold window* | held for your tap |
| Anything the engine could not verify (chain read failed) | held for your tap, never waved through |

\* The public Robinhood Chain RPC keeps state for only about the last ten minutes and has no trace methods, so on it the age check catches contracts deployed in that window. Set `RPC_URL` to an archive node for the full hold window.

Roadmap, not live yet: explorer and community scam flags, source verification, honeypot / sell-tax checks, caps in USD or tokens.

## Connect an agent

Create a key in the [app](https://vigilshield.xyz/app), then pick one of three doors. All share the same key and rules.

**MCP** (Claude Code, Claude Desktop, Cursor and other MCP clients), with tools `simulate_tx`, `submit_signed_tx`,
`check_approvals`, `risk_score`, `explain_verdict`, `get_rules`, `get_activity`:

```sh
claude mcp add --transport http vigil https://vigilshield.xyz/api/mcp \
  --header "Authorization: Bearer vgl_YOUR_KEY"
```

**RPC proxy**: swap the agent's RPC URL. Allowed sends are broadcast, held ones wait for you, blocked ones return error `-32003`.

```js
const wallet = createWalletClient({
  account,
  chain: robinhoodChain, // id 4663
  transport: http("https://vigilshield.xyz/api/rpc/vgl_YOUR_KEY"),
});
```

**REST**: ask before signing.

```sh
curl -X POST https://vigilshield.xyz/api/v1/check \
  -H "Authorization: Bearer vgl_YOUR_KEY" -H "content-type: application/json" \
  -d '{"from":"0xYourAgent","to":"0xRouter","value_eth":"0.01","data":"0x..."}'
```

```json
{ "verdict": "review", "risk": 25,
  "reasons": [{ "level": "review", "text": "1.5 ETH is over your 1 ETH per-send cap." }],
  "diff": [{ "dir": "out", "symbol": "ETH", "amount": "1.5" }],
  "simulated": { "status": "success", "gasUsed": 21000 } }
```

Vigil never asks for a private key or seed phrase. Agents keep signing their own transactions.

## Security

Found a hole? Please report it privately through
[GitHub security advisories](https://github.com/vigilshield/vigil/security/advisories/new), not in a public issue.

## Run locally

```sh
node engine/server.mjs          # http://127.0.0.1:5970
```

No dependencies. Environment variables (all optional):

| Var | Default | What |
|---|---|---|
| `PORT` / `HOST` | 5970 / 127.0.0.1 | listen address |
| `RPC_URL` | https://rpc.mainnet.chain.robinhood.com | chain RPC; a paid RPC makes the scan much faster |
| `RPC_CONC` / `RPC_RPS` | 6 / 12 | in-flight and per-second cap toward the RPC |
| `RECENT_BLOCKS` | 500000 | how far back the rolling approval index reaches |
| `SCAN_TOKENS` / `SCAN_BUDGET_MS` | 20 / 25000 | busiest tokens given a full-history scan, and the time budget for it |
| `NO_INDEX=1` | | skip the background indexer |
| `DATA_DIR` | engine/data | where the approval index and `firewall.json` (owners, key hashes, rules, log) live |

## Layout

| Path | What |
|---|---|
| `site/index.html`, `vigil.css`, `vigil.js` | landing page |
| `site/iso.js` | isometric SVG scene renderer used by every illustration |
| `site/img/logo-*.png` | logo and favicons |
| `site/docs.html`, `learn.html`, `security.html`, `terms.html`, `privacy.html`, `app.html` | sub-pages, generated by `pages/build.py` (Python 3.12+) |
| `site/page.css`, `page.js`, `app.js` | sub-page styles, docs helpers, the app |
| `engine/server.mjs` | static server, `/rpc` read proxy, `/api/scan`, `/api/stats` (aggregate public counters, no addresses), `/api/health`, approval indexer |
| `engine/firewall.mjs` | the firewall: checks, rules, keys, held sends, `/api/v1/*`, `/api/rpc/<key>`, `/api/mcp`, `/api/auth/*`, `/api/app/*` |
| `engine/crypto.mjs` | keccak256, secp256k1 recovery, RLP and signed-transaction decoding, no dependencies |
| `engine/data/approvals.json` | approval index cache (generated) |

## Approval scan, and why it works this way

The public RPC caps `eth_getLogs`: topic-only queries 30k blocks / 10k logs, an address list 100k blocks,
a single address with one value per topic 10M blocks. So the engine keeps a rolling index of every Approval
log in the recent window (which also ranks tokens by activity), and on a scan reads the owner's full history
on the busiest tokens, one token at a time, within a time budget. Live allowances are then checked with `eth_call`.

## How a check works

1. The send is replayed with `eth_simulateV1` on the head block (`traceTransfers` on, so ETH moves show up as transfer logs).
   If the wallet cannot cover the value, the simulation runs with a balance override and the shortfall becomes its own finding.
2. Transfer, Approval and ApprovalForAll logs give the balance change and any approvals the send grants.
3. Spenders and destinations are classified (contract or plain wallet), the target contract's age is found by bisecting `eth_getCode`.
4. Findings are matched against the owner's rules; the strongest finding sets the verdict.

Signed sends (RPC proxy `eth_sendRawTransaction`, REST `/api/v1/submit`, MCP `submit_signed_tx`) are decoded and the signer
recovered locally; allowed ones are broadcast, reviews are held for the owner for 24 h, blocks are refused with error `-32003`.

## License

MIT, see [LICENSE](LICENSE).
