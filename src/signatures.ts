// RFC 9421 HTTP Message Signatures — AgentPKI Mode B subset.
//
// Spec §7.2 requires signing at minimum:
//   @method, @target-uri, content-digest (if body present), @signature-params
// with `created`, `expires`, `keyid` (the passport token), and `alg="ed25519"`.
//
// This module produces the signature base string and the values for the
// `Signature-Input` and `Signature` headers. It does NOT do full RFC 9421
// canonicalization (header value normalization, structured field parsing,
// etc.) — only the AgentPKI subset.

import { ed25519 } from '@noble/curves/ed25519';
import { utf8ToBytes, base64Encode } from './util.js';

export interface SignatureComponents {
  method: string;
  /** Full target URI (scheme + host + path + query). */
  url: string;
  /** SHA-256 of the request body, base64 (standard, not base64url). */
  bodySha256?: string;
}

export interface SignatureMetadata {
  /** UNIX seconds at which the signature was created. */
  created: number;
  /** UNIX seconds after which the signature is invalid. ≤ created + 300 per spec. */
  expires: number;
  /** AgentPKI passport token — RFC 9421 `keyid` parameter. */
  keyid: string;
  alg: 'ed25519';
}

/**
 * Build the RFC 9421 signature base for AgentPKI Mode B.
 *
 * Output format (per RFC 9421 §2.5), one component per line, LF-separated:
 *   "@method": <METHOD>
 *   "@target-uri": <URL>
 *   "content-digest": sha-256=:<base64>:        (only if body present)
 *   "@signature-params": (...);created=...;expires=...;keyid="...";alg="..."
 *
 * Returns both the base (for signing/verifying) and the `Signature-Input`
 * header value (which callers attach to the request).
 */
export function buildSignatureBase(
  components: SignatureComponents,
  meta: SignatureMetadata,
): { base: string; signatureInput: string } {
  const covered: string[] = ['"@method"', '"@target-uri"'];
  const lines: string[] = [
    `"@method": ${components.method.toUpperCase()}`,
    `"@target-uri": ${components.url}`,
  ];

  if (components.bodySha256) {
    covered.push('"content-digest"');
    lines.push(`"content-digest": sha-256=:${components.bodySha256}:`);
  }

  const sigParams =
    `(${covered.join(' ')})` +
    `;created=${meta.created}` +
    `;expires=${meta.expires}` +
    `;keyid="${meta.keyid}"` +
    `;alg="${meta.alg}"`;

  lines.push(`"@signature-params": ${sigParams}`);

  return {
    base: lines.join('\n'),
    signatureInput: `sig1=${sigParams}`,
  };
}

/**
 * Sign a request per AgentPKI Mode B.
 *
 * Returns the values for the two headers the caller MUST add to the outbound
 * request: `Signature-Input` and `Signature`. The `keyid` parameter in
 * `Signature-Input` carries the passport token itself.
 */
export function signRequest(
  components: SignatureComponents,
  meta: SignatureMetadata,
  privateKey: Uint8Array,
): { signatureInput: string; signature: string } {
  const { base, signatureInput } = buildSignatureBase(components, meta);
  const sig = ed25519.sign(utf8ToBytes(base), privateKey);
  return {
    signatureInput,
    signature: `sig1=:${base64Encode(sig)}:`,
  };
}

/**
 * Verify a Mode B signature.
 *
 * Caller supplies the reconstructed components (typically from the incoming
 * request) and the public key bound to the passport's `cnf` claim.
 */
export function verifyRequestSignature(
  components: SignatureComponents,
  meta: SignatureMetadata,
  publicKey: Uint8Array,
  signatureB64: string,
): boolean {
  const { base } = buildSignatureBase(components, meta);
  const sig = base64SfvDecode(signatureB64);
  return ed25519.verify(sig, utf8ToBytes(base), publicKey);
}

// Extract bytes from an RFC 8941 byte-sequence value: `sig1=:<base64>:`
function base64SfvDecode(value: string): Uint8Array {
  // Accept either the full SFV form or a bare base64 string.
  const m = value.match(/^(?:sig1=)?:?([A-Za-z0-9+/=]+):?$/);
  if (!m || !m[1]) {
    throw new Error(`signatures.verify: malformed signature SFV value: ${value}`);
  }
  const b64 = m[1];
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
