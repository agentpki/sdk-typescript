# AgentPKI + Mastra

Cryptographic agent identity for agents built with [Mastra](https://mastra.ai/).

Same pattern as the [Vercel AI SDK examples](../vercel-ai-sdk/): create an AgentPKI client once, use `agent.fetch()` inside any tool's `execute()`. Mastra's `createTool` provides the function-call interface; the AgentPKI signing is captured in closure.

## Install

```bash
npm install @mastra/core @ai-sdk/openai zod @agentpki/sdk tsx
```

## The pattern (8 lines)

```ts
import { createTool } from '@mastra/core/tools';
import { AgentPKI } from '@agentpki/sdk';
import { z } from 'zod';

const apClient = new AgentPKI({ passportProvider: yourMintFn, mode: 'B' });

const fetchArticle = createTool({
  id: 'fetchArticle',
  description: 'Fetch an article from a URL',
  inputSchema: z.object({ url: z.string().url() }),
  execute: async ({ context }) => {
    const res = await apClient.fetch(context.url);  // ← signed
    return { content: await res.text() };
  },
});
```

## Examples

| File | Pattern |
|---|---|
| [`research-agent.ts`](./research-agent.ts) | Single Mastra agent fetching articles via signed GET |
| [`multi-agent.ts`](./multi-agent.ts) | Multiple Mastra agents/tools, each with its own AgentPKI identity + scope |

## Run

```bash
OPENAI_API_KEY=sk-... node --import tsx research-agent.ts
```

## Production setup

The examples generate keypairs locally for clarity. In production, replace `generateKeyPair()` + inline `signPassport()` with a call to your HSM-backed mint endpoint. See the [spec](https://agentpki.dev/spec/v0.1) §5 for issuer setup.

## License

MIT.
