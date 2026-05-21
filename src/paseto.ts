// PASETO v4.public primitives.
//
// Reference: https://github.com/paseto-standard/paseto-spec/blob/master/docs/Specification-v4.md
//
// v4.public uses Ed25519 (no key wrapping, no encryption). Token layout:
//   v4.public.<base64url(payload || signature)>[.<base64url(footer)>]
//
// Sign:   m2 = PAE(["v4.public.", payload, footer, implicit])
//         sig = Ed25519::Sign(sk, m2)
//         body = base64url(payload || sig)
//
// Verify: parse, recompute m2, Ed25519::Verify(pk, sig, m2)

import { ed25519 } from '@noble/curves/ed25519';
import { base64urlEncode, base64urlDecode, utf8ToBytes, concat, pae } from './util.js';

export const V4_PUBLIC_HEADER = 'v4.public.';

export interface ParseResult {
  /** Raw payload bytes (JSON-encoded passport, but treated as opaque here). */
  payloadBytes: Uint8Array;
  /** 64-byte Ed25519 signature. */
  signature: Uint8Array;
  /** Footer bytes (often empty). */
  footerBytes: Uint8Array;
}

const HEADER_BYTES = utf8ToBytes(V4_PUBLIC_HEADER);

/**
 * Produce a PASETO v4.public token.
 *
 * @param payloadBytes  Raw UTF-8 bytes of the payload (typically JSON).
 * @param privateKey    Ed25519 secret seed (32 bytes).
 * @param footerBytes   Optional footer bytes. Pass an empty Uint8Array to omit.
 * @param implicit      Optional implicit assertion. AgentPKI uses empty.
 */
export function sign(
  payloadBytes: Uint8Array,
  privateKey: Uint8Array,
  footerBytes: Uint8Array = new Uint8Array(0),
  implicit: Uint8Array = new Uint8Array(0),
): string {
  const m2 = pae(HEADER_BYTES, payloadBytes, footerBytes, implicit);
  const signature = ed25519.sign(m2, privateKey);
  const body = concat([payloadBytes, signature]);
  const token = V4_PUBLIC_HEADER + base64urlEncode(body);
  return footerBytes.length > 0 ? `${token}.${base64urlEncode(footerBytes)}` : token;
}

/**
 * Parse a PASETO v4.public token without verifying.
 *
 * SECURITY: Do not treat the returned bytes as authentic until you call verify().
 */
export function parse(token: string): ParseResult {
  if (!token.startsWith(V4_PUBLIC_HEADER)) {
    throw new Error('paseto.parse: token does not start with v4.public.');
  }
  const rest = token.slice(V4_PUBLIC_HEADER.length);
  const parts = rest.split('.');
  if (parts.length < 1 || parts.length > 2) {
    throw new Error(`paseto.parse: expected 1 or 2 dot-segments, got ${parts.length}`);
  }
  const bodyPart = parts[0];
  if (!bodyPart) {
    throw new Error('paseto.parse: empty body segment');
  }
  const body = base64urlDecode(bodyPart);
  if (body.length < 64) {
    throw new Error(`paseto.parse: body too short (${body.length} bytes) for 64-byte signature`);
  }
  const payloadBytes = body.slice(0, body.length - 64);
  const signature = body.slice(body.length - 64);
  const footerBytes = parts[1] ? base64urlDecode(parts[1]) : new Uint8Array(0);
  return { payloadBytes, signature, footerBytes };
}

/**
 * Verify a PASETO v4.public token against the given Ed25519 public key.
 *
 * Returns the parsed components on success, or null on signature failure.
 * Throws only on malformed tokens (use parse() in a try/catch first if you
 * need to distinguish malformed from bad-signature).
 */
export function verify(
  token: string,
  publicKey: Uint8Array,
  implicit: Uint8Array = new Uint8Array(0),
): ParseResult | null {
  const parsed = parse(token);
  const m2 = pae(HEADER_BYTES, parsed.payloadBytes, parsed.footerBytes, implicit);
  const ok = ed25519.verify(parsed.signature, m2, publicKey);
  return ok ? parsed : null;
}
