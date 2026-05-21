// One-off: generate an Ed25519 keypair and print it as TypeScript constants
// ready to paste into agentpki/demo-issuer/src/keys.ts.
//
// Run with:  pnpm tsx examples/gen-demo-key.ts
//
// SECURITY NOTE: The output of this script is a private key. Treat the
// captured hex string as secret material. For the v0.1 demo issuer it is
// intentionally hardcoded into source (the issuer is non-production), but
// real issuers MUST use HSM/KMS-resident keys per spec §5.3.

import { generateKeyPair, publicKeyToSpkiBase64 } from '../src/index.js';
import { bytesToHex } from '../src/util.js';

const { privateKey, publicKey } = generateKeyPair();
const generatedAt = new Date().toISOString();

const lines: string[] = [
  '// ⚠️  DEMO KEYPAIR — DO NOT USE IN PRODUCTION ⚠️',
  '//',
  `// Generated: ${generatedAt}`,
  '// Algorithm: Ed25519 (RFC 8032)',
  '// Curve:     edwards25519',
  '//',
  '// This file is checked into source. Anyone with the repository can mint',
  '// passports signed by this key. That is acceptable ONLY because the',
  '// demo issuer is explicitly non-production. Production issuers MUST',
  '// keep private key material in an HSM / KMS / TEE per spec §5.3.',
  '',
  `export const DEMO_KEY_ID = 'demo-2026-q2';`,
  '',
  `export const DEMO_PRIVATE_KEY_HEX = '${bytesToHex(privateKey)}';`,
  `export const DEMO_PUBLIC_KEY_HEX  = '${bytesToHex(publicKey)}';`,
  `export const DEMO_PUBLIC_KEY_SPKI = '${publicKeyToSpkiBase64(publicKey)}';`,
];

console.log(lines.join('\n'));
