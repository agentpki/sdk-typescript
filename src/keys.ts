// Ed25519 key utilities.
//
// AgentPKI uses Ed25519 (RFC 8032) for all signing. Private keys are 32-byte
// seeds; public keys are 32 bytes (the compressed Edwards y-coordinate).

import { ed25519 } from '@noble/curves/ed25519';
import { base64Encode } from './util.js';

export interface KeyPair {
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}

/**
 * Generate a new Ed25519 keypair using cryptographically secure randomness.
 *
 * The private key is a 32-byte seed; the public key is derived deterministically.
 */
export function generateKeyPair(): KeyPair {
  const privateKey = ed25519.utils.randomPrivateKey();
  const publicKey = ed25519.getPublicKey(privateKey);
  return { privateKey, publicKey };
}

/**
 * Derive the public key from a private key (seed).
 */
export function getPublicKey(privateKey: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(privateKey);
}

// Ed25519 SubjectPublicKeyInfo prefix per RFC 8410.
const SPKI_PREFIX = new Uint8Array([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);

/**
 * Wrap a raw 32-byte Ed25519 public key in a SubjectPublicKeyInfo (DER)
 * envelope per RFC 8410, suitable for publication in an issuer directory.
 */
export function publicKeyToSpki(publicKey: Uint8Array): Uint8Array {
  if (publicKey.length !== 32) {
    throw new Error(`publicKeyToSpki: expected 32-byte Ed25519 key, got ${publicKey.length} bytes`);
  }
  const out = new Uint8Array(SPKI_PREFIX.length + 32);
  out.set(SPKI_PREFIX, 0);
  out.set(publicKey, SPKI_PREFIX.length);
  return out;
}

/**
 * Convenience: produce the base64-encoded SPKI string ready to drop into an
 * IssuerKey.pubkey field.
 */
export function publicKeyToSpkiBase64(publicKey: Uint8Array): string {
  return base64Encode(publicKeyToSpki(publicKey));
}
