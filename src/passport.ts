// AgentPKI Passport — high-level sign / parse / verify.
//
// This module composes PASETO v4.public primitives (paseto.ts) with the
// AgentPKI passport schema (types.ts) and the temporal-claim checks required
// by spec §4 and §8.2.
//
// It deliberately does NOT do issuer-directory resolution, CRL checking, or
// site-policy enforcement. Those belong to the verifier, not the holder.

import * as paseto from './paseto.js';
import { utf8ToBytes, bytesToUtf8 } from './util.js';
import type {
  PassportPayload,
  PassportFooter,
  SignOptions,
  VerifyResult,
} from './types.js';

const MAX_LIFETIME_SECONDS = 86400; // Spec §4.2.1

/**
 * Sign an AgentPKI passport. Returns a v4.public PASETO token.
 *
 * Throws if the payload violates a spec invariant that the holder can check
 * locally — version mismatch, missing fields, lifetime > 24h, etc.
 */
export function signPassport(payload: PassportPayload, opts: SignOptions): string {
  validatePayloadForSigning(payload);
  const payloadBytes = utf8ToBytes(JSON.stringify(payload));
  const footerBytes = opts.kid
    ? utf8ToBytes(JSON.stringify({ kid: opts.kid } satisfies PassportFooter))
    : new Uint8Array(0);
  return paseto.sign(payloadBytes, opts.privateKey, footerBytes);
}

/**
 * Parse a passport without verifying its signature.
 *
 * Useful for inspecting the footer's `kid` so a verifier can pick the right
 * issuer key before performing the (expensive) cryptographic check.
 *
 * SECURITY: The returned payload and footer are NOT authenticated until
 * verifyPassport() succeeds. Do not make authorization decisions on them.
 */
export function parsePassport(token: string): {
  payload: PassportPayload;
  footer?: PassportFooter;
} {
  const parsed = paseto.parse(token);
  const payload = JSON.parse(bytesToUtf8(parsed.payloadBytes)) as PassportPayload;
  const result: { payload: PassportPayload; footer?: PassportFooter } = { payload };
  if (parsed.footerBytes.length > 0) {
    result.footer = JSON.parse(bytesToUtf8(parsed.footerBytes)) as PassportFooter;
  }
  return result;
}

export interface VerifyPassportOptions {
  /** Override "now" (UNIX seconds) — for tests and deterministic verification. */
  now?: number;
  /** If set, verifyPassport rejects tokens whose `iss` doesn't match. */
  expectedIssuer?: string;
}

/**
 * Verify a passport against a specific Ed25519 public key.
 *
 * Performs:
 *   1. PASETO v4.public signature verification
 *   2. Version check (v === 1)
 *   3. iss match (if expectedIssuer is provided)
 *   4. exp > now
 *   5. nbf ≤ now (if present)
 *
 * Does NOT check: revocation list, audience, capability scopes, abuse score,
 * or HTTP Message Signature binding. Those are the verifier's responsibility.
 */
export function verifyPassport(
  token: string,
  publicKey: Uint8Array,
  options: VerifyPassportOptions = {},
): VerifyResult {
  let parsed;
  try {
    parsed = paseto.parse(token);
  } catch (e) {
    return {
      valid: false,
      failureReason: 'malformed',
      failureDetail: e instanceof Error ? e.message : String(e),
    };
  }

  const sigOk = paseto.verify(token, publicKey);
  if (!sigOk) {
    return { valid: false, failureReason: 'bad_signature' };
  }

  let payload: PassportPayload;
  let footer: PassportFooter | undefined;
  try {
    payload = JSON.parse(bytesToUtf8(parsed.payloadBytes)) as PassportPayload;
    if (parsed.footerBytes.length > 0) {
      footer = JSON.parse(bytesToUtf8(parsed.footerBytes)) as PassportFooter;
    }
  } catch {
    return { valid: false, failureReason: 'malformed', failureDetail: 'payload or footer not valid JSON' };
  }

  if (payload.v !== 1) {
    return {
      valid: false,
      failureReason: 'malformed',
      failureDetail: `unsupported version v=${payload.v as number}`,
    };
  }

  if (options.expectedIssuer && payload.iss !== options.expectedIssuer) {
    return {
      valid: false,
      failureReason: 'malformed',
      failureDetail: `iss mismatch: expected "${options.expectedIssuer}", got "${payload.iss}"`,
    };
  }

  const now = options.now ?? Math.floor(Date.now() / 1000);

  if (typeof payload.exp !== 'number' || payload.exp < now) {
    return {
      valid: false,
      failureReason: 'expired',
      failureDetail: `exp=${payload.exp} < now=${now}`,
    };
  }

  if (typeof payload.nbf === 'number' && payload.nbf > now) {
    return {
      valid: false,
      failureReason: 'not_yet_valid',
      failureDetail: `nbf=${payload.nbf} > now=${now}`,
    };
  }

  const result: VerifyResult = { valid: true, payload };
  if (footer !== undefined) result.footer = footer;
  return result;
}

function validatePayloadForSigning(p: PassportPayload): void {
  if (p.v !== 1) throw new Error(`signPassport: v must be 1, got ${p.v as number}`);
  if (!p.iss) throw new Error('signPassport: iss required');
  if (!p.sub) throw new Error('signPassport: sub required');
  if (typeof p.iat !== 'number') throw new Error('signPassport: iat must be a number (UNIX seconds)');
  if (typeof p.exp !== 'number') throw new Error('signPassport: exp must be a number (UNIX seconds)');
  if (p.exp <= p.iat) throw new Error(`signPassport: exp (${p.exp}) must be > iat (${p.iat})`);
  if (p.exp - p.iat > MAX_LIFETIME_SECONDS) {
    throw new Error(
      `signPassport: spec §4.2.1 requires exp − iat ≤ 86400; got ${p.exp - p.iat}`,
    );
  }
  if (!p.jti || p.jti.length < 32) {
    throw new Error('signPassport: jti must be at least 32 hex chars (128 bits of entropy)');
  }
  if (p.tier !== 1 && p.tier !== 2 && p.tier !== 3) {
    throw new Error(`signPassport: tier must be 1, 2, or 3 (got ${p.tier as number})`);
  }
}
