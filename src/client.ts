// AgentPKI client — wraps `fetch` and attaches a passport to every request.
//
// In Mode B (default), the client also produces an RFC 9421 HTTP Message
// Signature bound to the request method, URL, and body hash.

import { signRequest } from './signatures.js';
import { base64Encode, sha256 } from './util.js';

export interface PassportProviderResult {
  /** PASETO v4.public token. */
  token: string;
  /** Ed25519 private key matching the passport's `cnf` claim. Required for Mode B. */
  cnfPrivateKey?: Uint8Array;
}

export type PassportProvider = () => Promise<PassportProviderResult> | PassportProviderResult;

export interface AgentPKIOptions {
  /** Returns a fresh passport on demand. Should rotate before expiry. */
  passportProvider: PassportProvider;
  /** Custom fetch implementation. Defaults to globalThis.fetch. */
  fetch?: typeof fetch;
  /** Wire format. Defaults to 'B' (RFC 9421 signed). */
  mode?: 'A' | 'B';
  /** Signature lifetime in seconds. Max 300 per spec. Default 120. */
  signatureLifetimeSeconds?: number;
}

const PASSPORT_HEADER = 'AgentPKI-Token';

export class AgentPKI {
  private readonly opts: AgentPKIOptions;

  constructor(opts: AgentPKIOptions) {
    this.opts = opts;
  }

  /**
   * Drop-in replacement for `fetch` that attaches an AgentPKI passport.
   *
   * In Mode B, also computes the request body's SHA-256 digest, adds a
   * `Content-Digest` header, and produces an RFC 9421 signature.
   */
  async fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const { token, cnfPrivateKey } = await this.opts.passportProvider();
    const mode = this.opts.mode ?? 'B';
    const fetchImpl = this.opts.fetch ?? globalThis.fetch;
    const lifetime = this.opts.signatureLifetimeSeconds ?? 120;

    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = (init.method ?? 'GET').toUpperCase();

    const headers = new Headers(init.headers);
    headers.set(PASSPORT_HEADER, token);

    if (mode === 'B') {
      if (!cnfPrivateKey) {
        throw new Error(
          'AgentPKI Mode B requires cnfPrivateKey from passportProvider',
        );
      }

      const bodyBytes = await normalizeBody(init.body);
      let bodySha256: string | undefined;
      if (bodyBytes && bodyBytes.length > 0) {
        const digest = await sha256(bodyBytes);
        bodySha256 = base64Encode(digest);
        headers.set('Content-Digest', `sha-256=:${bodySha256}:`);
      }

      const now = Math.floor(Date.now() / 1000);
      const components: { method: string; url: string; bodySha256?: string } = { method, url };
      if (bodySha256 !== undefined) components.bodySha256 = bodySha256;

      const { signatureInput, signature } = signRequest(
        components,
        { created: now, expires: now + lifetime, keyid: token, alg: 'ed25519' },
        cnfPrivateKey,
      );
      headers.set('Signature-Input', signatureInput);
      headers.set('Signature', signature);
    }

    return fetchImpl(input, { ...init, headers });
  }
}

async function normalizeBody(body: BodyInit | null | undefined): Promise<Uint8Array | null> {
  if (body === null || body === undefined) return null;
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString());
  // FormData and ReadableStream are not signable without consuming/cloning;
  // require the caller to pre-serialize.
  throw new Error(
    'AgentPKI Mode B: body must be string, Uint8Array, ArrayBuffer, Blob, or URLSearchParams. Got: ' +
      (body as object).constructor.name,
  );
}
