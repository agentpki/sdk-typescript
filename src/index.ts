// AgentPKI TypeScript SDK — public API barrel.
//
// Minimal surface for v0.1. SDK consumers typically use:
//   - generateKeyPair / publicKeyToSpkiBase64  (issuers, during onboarding)
//   - signPassport                              (issuers, on each mint)
//   - AgentPKI client                           (agents, on each request)
//   - resolveIssuerDirectory / verifyPassport   (verifiers, hot path)

export { signPassport, parsePassport, verifyPassport } from './passport.js';
export type { VerifyPassportOptions } from './passport.js';

export {
  resolveIssuerDirectory,
  selectKey,
  decodePublicKey,
  IssuerDirectoryError,
} from './directory.js';
export type { ResolveOptions, KeySelection } from './directory.js';

export {
  buildSignatureBase,
  signRequest,
  verifyRequestSignature,
} from './signatures.js';
export type { SignatureComponents, SignatureMetadata } from './signatures.js';

export { AgentPKI } from './client.js';
export type {
  AgentPKIOptions,
  PassportProvider,
  PassportProviderResult,
} from './client.js';

export { generateKeyPair, getPublicKey, publicKeyToSpki, publicKeyToSpkiBase64 } from './keys.js';
export type { KeyPair } from './keys.js';

export * as paseto from './paseto.js';
export * as util from './util.js';

export type {
  PassportPayload,
  PassportFooter,
  IssuerKey,
  IssuerDirectory,
  TrustTier,
  FailureReason,
  VerifyResult,
  SignOptions,
} from './types.js';
