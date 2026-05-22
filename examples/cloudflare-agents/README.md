# AgentPKI + Cloudflare Agents SDK

Cryptographic agent identity for agents built with Cloudflare's [Agents SDK](https://github.com/cloudflare/agents) (the `agents` npm package). Strategic fit: both AgentPKI's verifier and your agents live on Cloudflare Workers, so the round trip stays on-network.

## Install

```bash
npm install agents @agentpki/sdk
```

## The pattern

A Cloudflare Agent is a stateful Durable Object subclass. Capture an AgentPKI client on the agent instance, then use `this.agentpki.fetch()` inside any method/tool that makes an outbound request:

```ts
import { Agent, AgentNamespace } from 'agents';
import { AgentPKI } from '@agentpki/sdk';

export class ResearchAgent extends Agent<Env, State> {
  private agentpki = new AgentPKI({
    passportProvider: () => makePassport(this.name),  // per-instance identity
    mode: 'B',
  });

  async fetchArticle(url: string) {
    const res = await this.agentpki.fetch(url);   // ← signed
    return await res.text();
  }
}
```

Each Durable Object instance can have its **own AgentPKI identity** — Cloudflare's natural sharding pattern (one DO per agent) maps cleanly to one passport per agent.

## Example

[`agent.ts`](./agent.ts) — a stateful research agent with a signed `/fetch` endpoint, deployable as a Cloudflare Worker. See [`wrangler.toml`](./wrangler.toml) for the Durable Object binding.

## Deploy

```bash
cd examples/cloudflare-agents
wrangler deploy
```

Then call your agent via the Agents SDK routing:

```bash
curl -X POST https://<your-worker>.workers.dev/agents/research-agent/my-agent/fetch \
  -H 'content-type: application/json' \
  -d '{"target": "https://example.com/articles/hello"}'
```

## Production keys

The example generates a keypair in module scope. In production:

- Store the private key in a [Cloudflare Worker Secret](https://developers.cloudflare.com/workers/configuration/secrets/) (`wrangler secret put AGENTPKI_PRIVATE_KEY`)
- Load it at module init: `const privateKey = hexToBytes(env.AGENTPKI_PRIVATE_KEY)`
- For per-agent rotation, store individual agent keys in the Durable Object's storage via `this.setState(...)`

## License

MIT.
