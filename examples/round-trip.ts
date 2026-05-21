// Round-trip sanity check.
//
// Generates a keypair, signs a passport, parses it, verifies it, then tampers
// with it and confirms verification fails. Run with:
//   pnpm example
// from agentpki/sdk-typescript/.

import {
  generateKeyPair,
  signPassport,
  parsePassport,
  verifyPassport,
  publicKeyToSpkiBase64,
  signRequest,
  verifyRequestSignature,
} from '../src/index.js';
import { randomHex, sha256, base64Encode, utf8ToBytes } from '../src/util.js';

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const DIM = '\x1b[2m';
const RESET = '\x1b[0m';

let pass = 0;
let fail = 0;

function assert(name: string, cond: boolean, detail?: string): void {
  if (cond) {
    pass++;
    console.log(`  ${GREEN}✓${RESET} ${name}`);
  } else {
    fail++;
    console.log(`  ${RED}✗${RESET} ${name}${detail ? ` ${DIM}(${detail})${RESET}` : ''}`);
  }
}

console.log('\nAgentPKI SDK — round-trip sanity check\n');

// ─────────────────────────────────────────────────────────
console.log('1. Key generation');
const { privateKey, publicKey } = generateKeyPair();
assert('privateKey is 32 bytes', privateKey.length === 32, `got ${privateKey.length}`);
assert('publicKey is 32 bytes', publicKey.length === 32, `got ${publicKey.length}`);

const spkiB64 = publicKeyToSpkiBase64(publicKey);
console.log(`  ${DIM}SPKI base64: ${spkiB64}${RESET}`);

// ─────────────────────────────────────────────────────────
console.log('\n2. Passport signing');
const now = Math.floor(Date.now() / 1000);
const token = signPassport(
  {
    v: 1,
    iss: 'example.com',
    sub: 'agent:example.com/research-bot-v1',
    iat: now,
    exp: now + 3600,
    jti: randomHex(16),
    tier: 1,
    scope: ['read:articles', 'read:public-data'],
    rate: { rpm: 60, daily: 10000 },
  },
  { privateKey, kid: 'example-2026-q2' },
);
assert('token starts with v4.public.', token.startsWith('v4.public.'));
assert('token has footer segment', token.split('.').length === 4); // v4 . public . body . footer
console.log(`  ${DIM}Token (first 60 chars): ${token.slice(0, 60)}...${RESET}`);
console.log(`  ${DIM}Token length: ${token.length} bytes${RESET}`);

// ─────────────────────────────────────────────────────────
console.log('\n3. Passport parsing');
const parsed = parsePassport(token);
assert('parsed payload.iss === "example.com"', parsed.payload.iss === 'example.com');
assert('parsed payload.tier === 1', parsed.payload.tier === 1);
assert(
  'parsed footer.kid === "example-2026-q2"',
  parsed.footer?.kid === 'example-2026-q2',
);
assert(
  'parsed payload.scope contains read:articles',
  Array.isArray(parsed.payload.scope) && parsed.payload.scope.includes('read:articles'),
);

// ─────────────────────────────────────────────────────────
console.log('\n4. Passport verification (happy path)');
const verifyResult = verifyPassport(token, publicKey);
assert('valid === true', verifyResult.valid);
assert('payload.sub matches', verifyResult.payload?.sub === 'agent:example.com/research-bot-v1');
assert('footer.kid matches', verifyResult.footer?.kid === 'example-2026-q2');

// ─────────────────────────────────────────────────────────
console.log('\n5. Tamper detection');

// Tamper with the last char of the signature
const tamperedSig = token.slice(0, -2) + (token.slice(-2, -1) === 'A' ? 'B' : 'A') + token.slice(-1);
const tamperedResult = verifyPassport(tamperedSig, publicKey);
assert('tampered signature rejected', !tamperedResult.valid);
assert(
  'failureReason === "bad_signature"',
  tamperedResult.failureReason === 'bad_signature',
  `got ${tamperedResult.failureReason}`,
);

// Verify against wrong key
const { publicKey: wrongPub } = generateKeyPair();
const wrongKeyResult = verifyPassport(token, wrongPub);
assert('wrong key rejected', !wrongKeyResult.valid);

// ─────────────────────────────────────────────────────────
console.log('\n6. Expiry enforcement');
const expiredToken = signPassport(
  {
    v: 1,
    iss: 'example.com',
    sub: 'agent:example.com/research-bot-v1',
    iat: now - 7200,
    exp: now - 3600, // expired 1h ago
    jti: randomHex(16),
    tier: 1,
  },
  { privateKey },
);
const expiredResult = verifyPassport(expiredToken, publicKey);
assert('expired token rejected', !expiredResult.valid);
assert(
  'failureReason === "expired"',
  expiredResult.failureReason === 'expired',
  `got ${expiredResult.failureReason}`,
);

// ─────────────────────────────────────────────────────────
console.log('\n7. Lifetime cap (24h)');
let threwOnLifetimeViolation = false;
try {
  signPassport(
    {
      v: 1,
      iss: 'example.com',
      sub: 'agent:example.com/over-24h',
      iat: now,
      exp: now + 86401,
      jti: randomHex(16),
      tier: 1,
    },
    { privateKey },
  );
} catch {
  threwOnLifetimeViolation = true;
}
assert('25h passport rejected at signing', threwOnLifetimeViolation);

// ─────────────────────────────────────────────────────────
console.log('\n8. RFC 9421 signature round-trip');
const body = utf8ToBytes('{"hello":"world"}');
const bodyDigest = base64Encode(await sha256(body));
const sigCreated = Math.floor(Date.now() / 1000);
const sigMeta = {
  created: sigCreated,
  expires: sigCreated + 300,
  keyid: token,
  alg: 'ed25519' as const,
};
const { signatureInput, signature } = signRequest(
  { method: 'POST', url: 'https://example.com/api/foo', bodySha256: bodyDigest },
  sigMeta,
  privateKey,
);
assert('signatureInput contains content-digest', signatureInput.includes('"content-digest"'));
assert(
  'signature starts with sig1=:',
  signature.startsWith('sig1=:') && signature.endsWith(':'),
);

const sigOk = verifyRequestSignature(
  { method: 'POST', url: 'https://example.com/api/foo', bodySha256: bodyDigest },
  sigMeta,
  publicKey,
  signature,
);
assert('signed request verifies', sigOk);

// Tamper body
const sigTampered = verifyRequestSignature(
  { method: 'POST', url: 'https://example.com/api/foo', bodySha256: base64Encode(await sha256(utf8ToBytes('{"hello":"WORLD"}'))) },
  sigMeta,
  publicKey,
  signature,
);
assert('tampered body rejected', !sigTampered);

// ─────────────────────────────────────────────────────────
console.log(
  `\n${pass + fail} checks — ${GREEN}${pass} passed${RESET}${fail > 0 ? `, ${RED}${fail} failed${RESET}` : ''}\n`,
);
if (fail > 0) process.exit(1);
