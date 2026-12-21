// Minimal Ethereum crypto with no dependencies: keccak256, secp256k1 public-key recovery, RLP, and
// strict decoding of signed transactions (legacy / EIP-155, EIP-2930, EIP-1559). Only what the firewall needs:
// it never signs anything and never sees a private key.

/* ---------------- bytes ---------------- */
export const hexToBytes = (h) => { h = h.replace(/^0x/, ""); if (h.length % 2) h = "0" + h; const b = new Uint8Array(h.length / 2); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; };
export const bytesToHex = (b) => "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const concat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const toBig = (b) => (b.length ? BigInt(bytesToHex(b)) : 0n);
const bigTo32 = (n) => hexToBytes(n.toString(16).padStart(64, "0"));

/* ---------------- keccak256 ---------------- */
const RC = ["0x1", "0x8082", "0x800000000000808a", "0x8000000080008000", "0x808b", "0x80000001", "0x8000000080008081", "0x8000000000008009", "0x8a", "0x88", "0x80008009", "0x8000000a", "0x8000808b", "0x800000000000008b", "0x8000000000008089", "0x8000000000008003", "0x8000000000008002", "0x8000000000000080", "0x800a", "0x800000008000000a", "0x8000000080008081", "0x8000000000008080", "0x80000001", "0x8000000080008008"].map(BigInt);
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);
function keccakF(s) {
  const C = new Array(5), B = new Array(25);
  for (let r = 0; r < 24; r++) {
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) { const d = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) s[x + y] ^= d; }
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x++) s[x + y] = B[x + y] ^ (~B[((x + 1) % 5) + y] & M64 & B[((x + 2) % 5) + y]);
    s[0] ^= RC[r];
  }
}
export function keccak256(data) {
  if (typeof data === "string") data = new TextEncoder().encode(data);
  const rate = 136, q = rate - (data.length % rate), p = new Uint8Array(data.length + q);
  p.set(data); p[data.length] ^= 0x01; p[p.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let off = 0; off < p.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let k = 7; k >= 0; k--) v = (v << 8n) | BigInt(p[off + i * 8 + k]); s[i] ^= v; }
    keccakF(s);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) { let v = s[i]; for (let k = 0; k < 8; k++) { out[i * 8 + k] = Number(v & 0xffn); v >>= 8n; } }
  return out;
}

/* ---------------- secp256k1 recovery ---------------- */
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m = P) => { const r = a % m; return r < 0n ? r + m : r; };
const pow = (b, e, m = P) => { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
const inv = (a, m = P) => pow(a, m - 2n, m);
// Jacobian points [X, Y, Z]; Z = 0 is infinity
const jDouble = ([X, Y, Z]) => { if (!Y || !Z) return [0n, 1n, 0n]; const S = mod(4n * X * Y * Y), M = mod(3n * X * X), X3 = mod(M * M - 2n * S), Y3 = mod(M * (S - X3) - 8n * Y ** 4n), Z3 = mod(2n * Y * Z); return [X3, Y3, Z3]; };
const jAdd = (p, q) => {
  if (!p[2]) return q; if (!q[2]) return p;
  const [X1, Y1, Z1] = p, [X2, Y2, Z2] = q, Z1s = mod(Z1 * Z1), Z2s = mod(Z2 * Z2);
  const U1 = mod(X1 * Z2s), U2 = mod(X2 * Z1s), S1 = mod(Y1 * Z2s * Z2), S2 = mod(Y2 * Z1s * Z1);
  if (U1 === U2) return S1 === S2 ? jDouble(p) : [0n, 1n, 0n];
  const H = mod(U2 - U1), R = mod(S2 - S1), H2 = mod(H * H), H3 = mod(H2 * H), X3 = mod(R * R - H3 - 2n * U1 * H2);
  return [X3, mod(R * (U1 * H2 - X3) - S1 * H3), mod(H * Z1 * Z2)];
};
const jMul = (pt, k) => { let r = [0n, 1n, 0n], a = [pt[0], pt[1], 1n]; while (k > 0n) { if (k & 1n) r = jAdd(r, a); a = jDouble(a); k >>= 1n; } return r; };
const toAffine = ([X, Y, Z]) => { const zi = inv(Z), zi2 = mod(zi * zi); return [mod(X * zi2), mod(Y * zi2 * zi)]; };

// returns the 0x address that signed hash (32 bytes) with (r, s, recovery id 0/1), or null
export function recoverAddress(hash, r, s, recId) {
  r = BigInt(r); s = BigInt(s);
  if (r <= 0n || r >= N || s <= 0n || s >= N) return null;
  const x = r, ySq = mod(x ** 3n + 7n); let y = pow(ySq, (P + 1n) / 4n);
  if (mod(y * y) !== ySq) return null;
  if ((y & 1n) !== BigInt(recId & 1)) y = P - y;
  const z = toBig(hash), ri = inv(r, N);
  const sR = jMul([x, y], s), zG = jMul(G, mod(z, N)), neg = [zG[0], mod(-zG[1]), zG[2]];
  const D = jAdd(sR, neg); if (!D[2]) return null; // s·R = z·G: the key would be the point at infinity
  const Qj = jMul(toAffine(D), ri); if (!Qj[2]) return null;
  const Q = toAffine(Qj);
  return bytesToHex(keccak256(concat(bigTo32(Q[0]), bigTo32(Q[1]))).slice(12));
}

// personal_sign / EIP-191 message signature → signer address
export function recoverPersonal(message, sigHex) {
  const sig = hexToBytes(sigHex); if (sig.length !== 65) return null;
  const msg = new TextEncoder().encode(message), pre = new TextEncoder().encode("\x19Ethereum Signed Message:\n" + msg.length);
  let v = sig[64]; if (v >= 27) v -= 27;
  return recoverAddress(keccak256(concat(pre, msg)), toBig(sig.slice(0, 32)), toBig(sig.slice(32, 64)), v);
}

/* ---------------- RLP ---------------- */
// decode keeps each item's raw encoding (.raw) so signing payloads can be rebuilt byte for byte
// strict: every item must fit inside its parent, lengths must be canonical, nesting is capped
export function rlpDecode(b, i = 0, depth = 0, limit = b.length) {
  if (i >= limit) throw new Error("bad rlp: truncated");
  if (depth > 16) throw new Error("bad rlp: nested too deep");
  const f = b[i];
  const longLen = (ll) => { if (i + 1 + ll > limit || b[i + 1] === 0) throw new Error("bad rlp: length"); const n = Number(toBig(b.slice(i + 1, i + 1 + ll))); if (n < 56) throw new Error("bad rlp: non-canonical length"); return n; };
  const fit = (end) => { if (end > limit) throw new Error("bad rlp: item runs past its end"); return end; };
  if (f < 0x80) return { v: b.slice(i, i + 1), raw: b.slice(i, i + 1), end: i + 1 };
  if (f < 0xb8) { const n = f - 0x80, end = fit(i + 1 + n); if (n === 1 && b[i + 1] < 0x80) throw new Error("bad rlp: non-canonical byte"); return { v: b.slice(i + 1, end), raw: b.slice(i, end), end }; }
  if (f < 0xc0) { const ll = f - 0xb7, n = longLen(ll), end = fit(i + 1 + ll + n); return { v: b.slice(i + 1 + ll, end), raw: b.slice(i, end), end }; }
  let start, end;
  if (f < 0xf8) { start = i + 1; end = fit(start + (f - 0xc0)); } else { const ll = f - 0xf7; start = i + 1 + ll; end = fit(start + longLen(ll)); }
  const items = []; let j = start;
  while (j < end) { const it = rlpDecode(b, j, depth + 1, end); items.push(it); j = it.end; }
  if (j !== end) throw new Error("bad rlp");
  return { v: items, raw: b.slice(i, end), end, list: true };
}
const lenHeader = (n, base) => { if (n < 56) return new Uint8Array([base + n]); const h = hexToBytes(n.toString(16)); return concat(new Uint8Array([base + 55 + h.length]), h); };
export const rlpList = (encodedItems) => { const body = concat(...encodedItems); return concat(lenHeader(body.length, 0xc0), body); };
export const rlpBytes = (b) => (b.length === 1 && b[0] < 0x80 ? b : concat(lenHeader(b.length, 0x80), b));
const rlpInt = (n) => rlpBytes(n === 0n ? new Uint8Array(0) : hexToBytes(n.toString(16)));

/* ---------------- signed transactions ---------------- */
// → { type, chainId, nonce, to, value, data, gas, from, hash }
export const MAX_RAW_TX_BYTES = 32 * 1024;
const HALF_N = N >> 1n;
export function decodeSignedTx(rawHex) {
  if (typeof rawHex !== "string" || !/^0x([0-9a-fA-F]{2})+$/.test(rawHex)) throw new Error("transaction must be 0x-prefixed hex with whole bytes");
  if (rawHex.length - 2 > MAX_RAW_TX_BYTES * 2) throw new Error(`transaction is over ${MAX_RAW_TX_BYTES / 1024} KB`);
  const raw = hexToBytes(rawHex);
  const typed = raw[0] < 0x7f, type = typed ? raw[0] : 0;
  if (typed && type === 0) throw new Error("unsupported transaction type 0x00");
  if (typed && type !== 1 && type !== 2) throw new Error("unsupported transaction type " + type);
  const top = rlpDecode(raw, typed ? 1 : 0); if (!top.list) throw new Error("not a transaction");
  if (top.end !== raw.length) throw new Error("trailing bytes after the transaction");
  const f = top.v;
  const str = (k) => { if (!f[k] || f[k].list) throw new Error("bad transaction field"); return f[k].v; };
  const val = (k) => { const b = str(k); if (b.length > 32 || (b.length && b[0] === 0)) throw new Error("bad integer field"); return toBig(b); };
  const addr = (k) => { const b = str(k); if (b.length !== 0 && b.length !== 20) throw new Error("bad address field"); return b.length ? bytesToHex(b) : null; };
  const data = (k) => bytesToHex(str(k));
  let tx, payload, recId;
  if (type === 0) {
    if (f.length !== 9) throw new Error("bad legacy transaction");
    const v = val(6); tx = { nonce: val(0), gas: val(2), to: addr(3), value: val(4), data: data(5), gasPrice: val(1) };
    if (v >= 35n) { tx.chainId = (v - 35n) / 2n; recId = Number((v - 35n) % 2n); payload = rlpList([...f.slice(0, 6).map((x) => x.raw), rlpInt(tx.chainId), rlpInt(0n), rlpInt(0n)]); }
    else if (v === 27n || v === 28n) { tx.chainId = null; recId = Number(v - 27n); payload = rlpList(f.slice(0, 6).map((x) => x.raw)); }
    else throw new Error("bad signature v");
    tx.r = val(7); tx.s = val(8);
  } else {
    const k = type === 1 ? 8 : 9; if (f.length !== k + 3) throw new Error("bad typed transaction");
    if (!f[k - 1].list) throw new Error("bad access list");
    tx = type === 1 ? { chainId: val(0), nonce: val(1), gasPrice: val(2), gas: val(3), to: addr(4), value: val(5), data: data(6) }
                    : { chainId: val(0), nonce: val(1), maxPriorityFeePerGas: val(2), maxFeePerGas: val(3), gas: val(4), to: addr(5), value: val(6), data: data(7) };
    const yp = val(k); if (yp > 1n) throw new Error("bad signature y parity");
    recId = Number(yp); tx.r = val(k + 1); tx.s = val(k + 2);
    payload = concat(new Uint8Array([type]), rlpList(f.slice(0, k).map((x) => x.raw)));
  }
  if (tx.s > HALF_N) throw new Error("bad signature: high s (EIP-2)");
  tx.type = type;
  tx.from = recoverAddress(keccak256(payload), tx.r, tx.s, recId);
  if (!tx.from) throw new Error("bad signature");
  tx.hash = bytesToHex(keccak256(raw));
  return tx;
}
