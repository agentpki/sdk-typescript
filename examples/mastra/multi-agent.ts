/**
 * Multi-agent example — multiple Mastra tools with separate AgentPKI
 * identities. Audit trails at destinations show each sub-agent's passport
 * individually rather than one monolithic identity.
 *
 *   OPENAI_API_KEY=sk-... node --import tsx multi-agent.ts
 */

import { Mastra } from '@mastra/core';
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { openai } from '@ai-sdk/openai';
import { z } from 'zod';
import { AgentPKI, generateKeyPair, signPassport, util } from '@agentpki/sdk';

function makeApClient(sub: string, scope: string[]) {
  const { privateKey } = generateKeyPair();
  return new AgentPKI({
    passportProvider: () => {
      const now = Math.floor(Date.now() / 1000);
      return {
        token: signPassport(
          {
            v: 1,
            iss: 'mastra-multi.example',
            sub,
            iat: now,
            exp: now + 600,
            jti: util.randomHex(16),
            tier: 1,
            scope,
          },
          { privateKey, kid: 'mastra-multi-q2' },
        ),
        cnfPrivateKey: privateKey,
      };
    },
    mode: 'B',
  });
}

const researcherClient = makeApClient('agent:mastra-multi/researcher', ['read:articles']);
const writerClient = makeApClient('agent:mastra-multi/writer', ['write:drafts']);

const research = createTool({
  id: 'research',
  description: 'Search news for articles on a given topic.',
  inputSchema: z.object({ topic: z.string() }),
  outputSchema: z.object({ results: z.string() }),
  execute: async ({ context }) => {
    const res = await researcherClient.fetch(
      `https://news.example/search?q=${encodeURIComponent(context.topic)}`,
    );
    return { results: await res.text() };
  },
});

const draft = createTool({
  id: 'draft',
  description: 'Save a draft article in the CMS.',
  inputSchema: z.object({ title: z.string(), body: z.string() }),
  outputSchema: z.object({ draft_id: z.string() }),
  execute: async ({ context }) => {
    const res = await writerClient.fetch('https://cms.example/drafts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(context),
    });
    const data = (await res.json()) as { id?: string };
    return { draft_id: data.id ?? 'unknown' };
  },
});

const coordinator = new Agent({
  name: 'coordinator',
  instructions:
    'You coordinate research → draft workflows. First call research to gather articles, then call draft to save a brief summary.',
  model: openai('gpt-4o-mini'),
  tools: { research, draft },
});

const mastra = new Mastra({ agents: { coordinator } });

async function main() {
  const result = await mastra.getAgent('coordinator').generate(
    'Research recent AI safety news, then draft a brief 200-word summary.',
  );
  console.log(result.text);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
