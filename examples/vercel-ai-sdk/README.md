# AgentPKI + Vercel AI SDK

Add cryptographic agent identity to any agent built with the [Vercel AI SDK](https://sdk.vercel.ai/). Every outbound HTTP request a tool makes is automatically signed with an AgentPKI passport — sites verify the agent's identity, trust tier, and capability scope in &lt;50 ms at the edge before serving.

## Why this matters

When a Vercel AI SDK agent fetches from a third-party site, that site currently can't distinguish your legitimate agent from a scraper. Most sites either overblock (rejecting agents whose users have authorized them) or underblock (allowing scrapers). AgentPKI gives the destination a cryptographic signal: *"this is a real `{your-company}` agent with scope `X`."* The site's bot-defense vendor verifies the passport in &lt;50 ms and routes accordingly — allow / throttle / deny.

## Install

```bash
npm install ai @ai-sdk/openai zod @agentpki/sdk
```

## The integration pattern in 8 lines

```ts
import { tool } from 'ai';
import { z } from 'zod';
import { AgentPKI } from '@agentpki/sdk';

// Create the client once
const agent = new AgentPKI({ passportProvider: yourMintFn, mode: 'B' });

// Use agent.fetch instead of bare fetch inside any tool's execute()
const fetchArticle = tool({
  description: 'Fetch an article',
  parameters: z.object({ url: z.string().url() }),
  execute: async ({ url }) => (await agent.fetch(url)).text(),
});
```

That's the whole story. `agent.fetch` is a drop-in for `fetch` that attaches:

- the AgentPKI passport in an `AgentPKI-Token:` header, and
- an RFC 9421 HTTP Message Signature in Mode B (signs method + URL + body hash)

The destination's verifier checks both before returning data.

## Runnable examples

| File | What it shows |
|---|---|
| [`research-agent.ts`](./research-agent.ts) | Minimal: an agent fetches articles via signed GET |
| [`commerce-agent.ts`](./commerce-agent.ts) | Mode B body-signing for agent-initiated purchases (`purchase:up-to-100usd` scope) |
| [`multi-agent.ts`](./multi-agent.ts) | Multiple agents in one app, each with own identity + scope (research/draft/audit) |

Each example sets up a local keypair for clarity. In production, replace `generateKeyPair()` + inline `signPassport()` with a call to your company's HSM-backed mint endpoint (see "Production setup" below).

```bash
# Run any example (requires OPENAI_API_KEY or your provider's equivalent)
OPENAI_API_KEY=sk-... node --import tsx research-agent.ts
```

## Production setup

The examples generate keypairs locally so they run without any external dependencies. Real deployments use:

```ts
const agent = new AgentPKI({
  passportProvider: async () => {
    // Call YOUR company's mint endpoint with YOUR internal auth.
    // The mint endpoint is HSM-backed and signs passports per spec §5.4.
    const res = await fetch('https://mycompany.com/internal/agent-mint', {
      headers: { authorization: `Bearer ${process.env.INTERNAL_AGENT_AUTH}` },
    });
    const { token, cnfPrivateKey } = await res.json();
    return { token, cnfPrivateKey: hexToBytes(cnfPrivateKey) };
  },
  mode: 'B',
  signatureLifetimeSeconds: 120,
});
```

The SDK calls `passportProvider` on every outbound request. Your implementation should:
- Cache the passport locally until `exp` is within 5 minutes
- Refresh ahead of expiry to avoid burst-load on your mint endpoint
- Rotate the `cnfPrivateKey` whenever the passport is rotated

See the [spec](https://agentpki.dev/spec/v0.1) §5 (Issuance) and §7 (Wire formats) for the full story.

## How verification works on the other side

When your agent's tool fetches `https://reuters.com/api/article/123`, the request looks like:

```
GET /api/article/123 HTTP/1.1
Host: reuters.com
AgentPKI-Token: v4.public.eyJpc3M...
Signature-Input: sig1=("@method" "@target-uri");created=...;keyid="v4.public.eyJ...";alg="ed25519"
Signature: sig1=:base64sig:
```

Reuters' edge calls `POST https://verify.agentpki.dev/v1/verify` with that token. The verifier:

1. Fetches the issuer directory at `https://mycompany.com/.well-known/agentpki-issuer.json`
2. Selects the right Ed25519 public key by the passport's `kid`
3. Verifies the PASETO v4 signature
4. Verifies the RFC 9421 HTTP Message Signature against the request
5. Returns a verdict in ~5 ms (cached) or ~50 ms (cold)

Reuters' bot-defense pipeline reads `verdict: "allow"` + the scope/tier, and serves the article.

## Composes with other identity protocols

AgentPKI is intentionally complementary to:

- **MCP authentication** (Anthropic) — internal protocol; AgentPKI is the *outbound* identity layer
- **A2A** (Google) — agent-to-agent; AgentPKI maps onto A2A principal identities
- **Kite Agent Passport** — commerce-focused, blockchain-anchored; AgentPKI provides the underlying identity primitive
- **SPIFFE/SPIRE** — workload identity inside an org; AgentPKI is cross-org

An agent can hold a SPIFFE SVID for internal calls and an AgentPKI passport for external calls; the two are not interchangeable.

## License

Examples are MIT-licensed. Use them as starting points for your own agents.
