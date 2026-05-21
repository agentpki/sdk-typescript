// Encoding and PASETO Pre-Authentication Encoding helpers.
//
// Designed to run identically in browsers, Cloudflare Workers, Bun, Deno, and
// Node 18+. Uses only universally-available primitives: TextEncoder/Decoder,
// atob/btoa, DataView.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const utf8ToBytes = (s: string): Uint8Array => encoder.encode(s);
export const bytesToUtf8 = (b: Uint8Array): string => decoder.decode(b);

export function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

// base64url (RFC 4648 §5) — no padding, '-' and '_' instead of '+' and '/'.
export function base64urlEncode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function base64urlDecode(s: string): Uint8Array {
  const norm = s.replaceAll('-', '+').replaceAll('_', '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Standard base64 (RFC 4648 §4) — used by RFC 9421 byte-sequence values.
export function base64Encode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}

export function base64Decode(s: string): Uint8Array {
  const padded = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Little-endian uint64 with high bit cleared, per PASETO PAE convention.
export function le64(n: bigint): Uint8Array {
  const buf = new Uint8Array(8);
  const view = new DataView(buf.buffer);
  const masked = n & ((1n << 63n) - 1n);
  view.setBigUint64(0, masked, true);
  return buf;
}

// Pre-Authentication Encoding per PASETO spec §2.
//   PAE([]) = 0x0000000000000000
//   PAE(x) = LE64(|x|) || LE64(|x[0]|) || x[0] || ...
export function pae(...pieces: Uint8Array[]): Uint8Array {
  const parts: Uint8Array[] = [le64(BigInt(pieces.length))];
  for (const piece of pieces) {
    parts.push(le64(BigInt(piece.length)));
    parts.push(piece);
  }
  return concat(parts);
}

// SHA-256 via Web Crypto. Available in all modern runtimes targeted by the SDK.
export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return new Uint8Array(buf);
}

// Hex helpers — used for jti generation.
export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i]!.toString(16).padStart(2, '0');
  }
  return s;
}

// Cryptographically secure random hex of a given byte length.
// 16 bytes = 32 hex chars = 128 bits of entropy (minimum required for jti).
export function randomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}
