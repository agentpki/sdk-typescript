# AgentPKI + LangChain JS

Cryptographic agent identity for agents built with [LangChain JS](https://js.langchain.com/).

Same pattern: capture an AgentPKI client once, use `agent.fetch()` inside any tool's execute function. The tool definition uses LangChain's `tool()` helper but the signing pattern is unchanged.

## Install

```bash
npm install langchain @langchain/openai @langchain/core @langchain/langgraph zod @agentpki/sdk tsx
```

## The pattern

```ts
import { tool } from '@langchain/core/tools';
import { AgentPKI } from '@agentpki/sdk';
import { z } from 'zod';

const apClient = new AgentPKI({ passportProvider: yourMintFn, mode: 'B' });

const fetchArticle = tool(
  async ({ url }) => {
    const res = await apClient.fetch(url);  // ← signed
    return await res.text();
  },
  {
    name: 'fetchArticle',
    description: 'Fetch an article from a URL',
    schema: z.object({ url: z.string().url() }),
  },
);
```

## Examples

| File | Pattern |
|---|---|
| [`research-agent.ts`](./research-agent.ts) | Single LangGraph ReAct agent with signed `fetch` |
| [`multi-agent.ts`](./multi-agent.ts) | Multiple tools, each with its own AgentPKI identity + scope |

## Run

```bash
OPENAI_API_KEY=sk-... node --import tsx research-agent.ts
```

## License

MIT.
