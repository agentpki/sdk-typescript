// Issuer directory resolution per spec §6.
//
// Each issuer publishes a directory document at
//   https://<issuer>/.well-known/agentpki-issuer.json
// containing current public keys, revoked keys, KYB metadata, CRL URL, and
// (for T2+) a root-signed attestation.
//
// This module fetches and parses the document, selects the right key for a
// given footer.kid, and decodes the SPKI-wrapped public key to raw bytes.

import type { IssuerDirectory, IssuerKey } from './types.js';
import { base64Decode } from './util.js';

export class IssuerDirectoryError extends Error {
  public readonly issuer: string;
  public override readonly cause?: unknown;

  constructor(message: string, issuer: string, cause?: unknown) {
    super(message);
    this.name = 'IssuerDirectoryError';
    this.issuer = issuer;
    if (cause !== undefined) this.cause = cause;
  }
}

export interface ResolveOptions {
  /** Override the default fetch (useful in Cloudflare Workers or tests). */
  fetch?: typeof fetch;
  /** Override the well-known URL (testing). */
  urlOverride?: string;
  /** Request timeout in ms. Default 5000. */
  timeoutMs?: number;
}

/**
 * Fetch and validate an issuer's directory document.
 *
 * Validation performed:
 *   - HTTP 2xx
 *   - JSON parse succeeds
 *   - `v` === 1
 *   - `issuer` matches the requested DNS name
 *   - `current_keys` is non-empty
 *
 * Does NOT verify `signed_by_root` here — that requires the root pubkey,
 * which is the caller's responsibility (verifier loads it from a pinned
 * source).
 */
export async function resolveIssuerDirectory(
  issuer: string,
  opts: ResolveOptions = {},
): Promise<IssuerDirectory> {
  const url = opts.urlOverride ?? `https://${issuer}/.well-known/agentpki-issuer.json`;
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 5000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (e) {
    throw new IssuerDirectoryError(
      `fetch failed for ${url}: ${e instanceof Error ? e.message : String(e)}`,
      issuer,
      e,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new IssuerDirectoryError(`HTTP ${res.status} fetching ${url}`, issuer);
  }

  let doc: IssuerDirectory;
  try {
    doc = (await res.json()) as IssuerDirectory;
  } catch (e) {
    throw new IssuerDirectoryError(
      `invalid JSON at ${url}: ${e instanceof Error ? e.message : String(e)}`,
      issuer,
      e,
    );
  }

  if (doc.v !== 1) {
    throw new IssuerDirectoryError(`unsupported directory version: ${doc.v}`, issuer);
  }
  if (doc.issuer !== issuer) {
    throw new IssuerDirectoryError(
      `issuer mismatch: expected "${issuer}", document declares "${doc.issuer}"`,
      issuer,
    );
  }
  if (!Array.isArray(doc.current_keys) || doc.current_keys.length === 0) {
    throw new IssuerDirectoryError('directory has no current_keys', issuer);
  }

  return doc;
}

export type KeySelection =
  | { status: 'current'; key: IssuerKey }
  | { status: 'revoked'; kid: string; revokedAt: number; reason: string }
  | { status: 'not_found'; reason: string };

/**
 * Select the appropriate signing key from an issuer directory.
 *
 * If `kid` is provided (because the passport's footer specified one), look up
 * that exact key — first in revoked_keys (to detect revoked-key signing
 * attempts), then in current_keys.
 *
 * If no `kid`, return the current key with the most recent `valid_from`
 * (callers should iterate and retry if a passport doesn't validate against it,
 * but the most-recent-first ordering matches the spec recommendation).
 */
export function selectKey(
  doc: IssuerDirectory,
  kid: string | undefined,
  now: number = Math.floor(Date.now() / 1000),
): KeySelection {
  if (kid && doc.revoked_keys) {
    const revoked = doc.revoked_keys.find((k) => k.kid === kid);
    if (revoked) {
      return { status: 'revoked', kid, revokedAt: revoked.revoked_at, reason: revoked.reason };
    }
  }

  if (kid) {
    const found = doc.current_keys.find((k) => k.kid === kid);
    if (!found) {
      return { status: 'not_found', reason: `kid "${kid}" not in current_keys` };
    }
    if (found.valid_from > now) {
      return { status: 'not_found', reason: `kid "${kid}" not yet valid (valid_from > now)` };
    }
    if (found.valid_to < now) {
      return { status: 'not_found', reason: `kid "${kid}" expired (valid_to < now)` };
    }
    return { status: 'current', key: found };
  }

  const candidates = doc.current_keys
    .filter((k) => k.valid_from <= now && k.valid_to >= now)
    .sort((a, b) => b.valid_from - a.valid_from);

  const first = candidates[0];
  if (!first) {
    return { status: 'not_found', reason: 'no current_keys are currently within validity window' };
  }
  return { status: 'current', key: first };
}

// Ed25519 SubjectPublicKeyInfo prefix per RFC 8410:
//   SEQUENCE (2A) {
//     SEQUENCE (05) { OID 1.3.101.112 (Ed25519) }
//     BIT STRING (21 00 || raw pubkey)
//   }
// Full prefix is 12 bytes followed by the 32-byte key.
const ED25519_SPKI_PREFIX = new Uint8Array([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);

function hasEd25519SpkiPrefix(b: Uint8Array): boolean {
  if (b.length < ED25519_SPKI_PREFIX.length) return false;
  for (let i = 0; i < ED25519_SPKI_PREFIX.length; i++) {
    if (b[i] !== ED25519_SPKI_PREFIX[i]) return false;
  }
  return true;
}

/**
 * Decode an issuer key's `pubkey` field to a raw 32-byte Ed25519 public key.
 *
 * Accepts either:
 *   - 44-byte base64-encoded SubjectPublicKeyInfo (the spec's recommended form), or
 *   - 32-byte raw key (informal but widely used in dev/testing).
 */
export function decodePublicKey(pubkeyB64: string): Uint8Array {
  const decoded = base64Decode(pubkeyB64);
  if (decoded.length === 32) return decoded;
  if (decoded.length === 44 && hasEd25519SpkiPrefix(decoded)) {
    return decoded.slice(ED25519_SPKI_PREFIX.length);
  }
  throw new Error(
    `decodePublicKey: expected 32-byte raw or 44-byte SPKI Ed25519 key, got ${decoded.length} bytes`,
  );
}
