// Type definitions for AgentPKI Protocol v0.1.
//
// Field names and constraints follow the spec exactly. Do not rename or alias
// these properties — they appear on the wire.

export type TrustTier = 1 | 2 | 3;

export interface PassportPayload {
  /** Protocol major version. MUST be 1 for this spec. */
  v: 1;
  /** Issuer DNS name in lower-case (e.g., "anthropic.com"). */
  iss: string;
  /** Agent identifier, assigned by issuer. Spec recommends `agent:<iss>/<name>`. */
  sub: string;
  /** Issued-at, UNIX seconds. */
  iat: number;
  /** Expiry, UNIX seconds. Spec §4.2.1 requires exp − iat ≤ 86400. */
  exp: number;
  /** Unique token identifier. Spec requires ≥128 bits of entropy. */
  jti: string;
  /** Trust tier per spec §5.2. */
  tier: TrustTier;
  /** Intended audience: domain, array of domains, or "*". Default "*". */
  aud?: string | string[];
  /** Not-before, UNIX seconds. */
  nbf?: number;
  /** Capability scopes asserted by the issuer. See spec §9. */
  scope?: string[];
  /** Issuer-suggested rate hint (advisory). */
  rate?: { rpm?: number; daily?: number };
  /** Confirmation key for Mode B (HTTP Message Signatures). */
  cnf?: { jwk: JsonWebKey };
  /** Issuer-specific extension data. Keys MUST be DNS-namespaced. */
  ext?: Record<string, unknown>;
}

export interface PassportFooter {
  /** Key identifier selecting which issuer key signed this passport. */
  kid: string;
}

export interface IssuerKey {
  kid: string;
  alg: 'Ed25519';
  /**
   * Base64-encoded SubjectPublicKeyInfo (DER) per RFC 8410, or raw 32-byte
   * Ed25519 public key as base64. The directory loader accepts both.
   */
  pubkey: string;
  valid_from: number;
  valid_to: number;
}

export interface IssuerDirectory {
  v: 1;
  issuer: string;
  name: string;
  tier: TrustTier;
  current_keys: IssuerKey[];
  revoked_keys?: Array<{
    kid: string;
    revoked_at: number;
    reason: string;
  }>;
  kyb?: {
    verified_by: string;
    verified_at: number;
    legal_name: string;
    jurisdiction: string;
  };
  crl_url: string;
  abuse_report_url: string;
  contact: {
    abuse: string;
    security: string;
  };
  signed_by_root?: string;
}

export type FailureReason =
  | 'malformed'
  | 'bad_signature'
  | 'expired'
  | 'not_yet_valid'
  | 'unknown_issuer'
  | 'revoked'
  | 'revoked_key'
  | 'tier_too_low'
  | 'missing_scope'
  | 'audience_mismatch'
  | 'signature_mode_required'
  | 'signature_invalid'
  | 'abuse_threshold_exceeded'
  | 'replay_detected';

export interface VerifyResult {
  valid: boolean;
  payload?: PassportPayload;
  footer?: PassportFooter;
  failureReason?: FailureReason;
  failureDetail?: string;
}

export interface SignOptions {
  /** Ed25519 private key seed (32 bytes). */
  privateKey: Uint8Array;
  /** Key identifier included in the footer for selective verification. */
  kid?: string;
}
