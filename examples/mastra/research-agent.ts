/**
 * Research agent — Mastra + AgentPKI.
 *
 * Mastra's createTool gives us the function-call interface. The AgentPKI
 * client is captured in closure and used inside execute(). Pattern is
 * identical to the Vercel AI SDK examples; only the framework imports differ.
 *
 *   OPENAI_API_KEY=sk-... node --import tsx research-agent.ts
 */

import { Mastra } from '@mastra/core';
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { openai } from '@ai-sdk/openai';
import { z } from 'zod';
import { AgentPKI, generateKeyPair, signPassport, util } from '@agentpki/sdk';

// ── 1. AgentPKI client — in production, passportProvider calls your HSM-backed mint
const { privateKey } = generateKeyPair();
const apClient = new AgentPKI({
  passportProvider: () => {
    const now = Math.floor(Date.now() / 1000);
    return {
      token: signPassport(
        {
          v: 1,
          iss: 'mastra-demo.example',
          sub: 'agent:mastra-demo/researcher',
          iat: now,
          exp: now + 3600,
          jti: util.randomHex(16),
          tier: 1,
          scope: ['read:articles', 'read:public-data'],
        },
        { privateKey, kid: 'mastra-demo-q2' },
      ),
      cnfPrivateKey: privateKey,
    };
  },
  mode: 'B', // RFC 9421 HTTP Message Signatures
});

// ── 2. Define a Mastra tool whose execute() uses the signed client
const fetchArticle = createTool({
  id: 'fetchArticle',
  description: 'Fetch the full text of an article from a URL.',
  inputSchema: z.object({
    url: z.string().url().describe('The article URL to fetch'),
  }),
  outputSchema: z.object({
    url: z.string(),
    length: z.number(),
    content: z.string(),
  }),
  execute: async ({ context }) => {
    const res = await apClient.fetch(context.url);
    const text = await res.text();
    return { url: context.url, length: text.length, content: text.slice(0, 4000) };
  },
});

// ── 3. Wire into a Mastra Agent
const researcher = new Agent({
  name: 'researcher',
  instructions:
    'You are a research assistant. When asked about a URL, use fetchArticle then summarize the article in 3 sentences.',
  model: openai('gpt-4o-mini'),
  tools: { fetchArticle },
});

const mastra = new Mastra({ agents: { researcher } });

async function main() {
  const result = await mastra.getAgent('researcher').generate(
    'Please summarize this article: https://example.com/articles/agentpki-launches',
  );
  console.log(result.text);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
