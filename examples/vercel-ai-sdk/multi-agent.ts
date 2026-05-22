/**
 * Multi-agent example — multiple AgentPKI identities in one Vercel AI SDK app.
 *
 * Pattern: a single application orchestrates three specialized sub-agents
 * (researcher, writer, auditor). Each has its OWN cryptographic identity
 * and its OWN scope — so destinations can see exactly which sub-agent did
 * what, and apply different policies to each.
 *
 * This matches how real enterprise agent fleets are structured: one
 * "coordinator" surfaces tools that internally delegate to capability-
 * scoped workers. The audit trail at any destination shows individual
 * worker passports, not a single monolithic identity.
 *
 * Setup:
 *   npm install ai @ai-sdk/openai zod @agentpki/sdk tsx
 *   export OPENAI_API_KEY=sk-...
 *   node --import tsx multi-agent.ts
 */

import { streamText, tool } from 'ai';
import { openai } from '@ai-sdk/openai';
import { z } from 'zod';
import { AgentPKI, generateKeyPair, signPassport, util } from '@agentpki/sdk';

// ─────────────────────────────────────────────────────────────────────────
// Factory: spin up an AgentPKI client with a given sub/scope.
// In production, each sub-agent would call the issuer's mint endpoint
// with its own internal auth, not generate keys locally.
// ─────────────────────────────────────────────────────────────────────────

function makeAgent(sub: string, scope: string[]) {
  const { privateKey } = generateKeyPair();
  return new AgentPKI({
    passportProvider: () => {
      const now = Math.floor(Date.now() / 1000);
      return {
        token: signPassport(
          {
            v: 1,
            iss: 'multi-agent.example',
            sub,
            iat: now,
            exp: now + 600,
            jti: util.randomHex(16),
            tier: 1,
            scope,
          },
          { privateKey, kid: 'multi-2026-q2' },
        ),
        cnfPrivateKey: privateKey,
      };
    },
    mode: 'B',
  });
}

const researcher = makeAgent('agent:multi/researcher', ['read:articles', 'read:public-data']);
const writer     = makeAgent('agent:multi/writer',     ['write:drafts']);
const auditor    = makeAgent('agent:multi/auditor',    ['read:audit-logs']);

// ─────────────────────────────────────────────────────────────────────────
// Tools — each uses the matching sub-agent's signed fetch.
// ─────────────────────────────────────────────────────────────────────────

const research = tool({
  description: 'Search the news for articles about a topic. Returns a list of headlines + URLs.',
  parameters: z.object({ topic: z.string() }),
  execute: async ({ topic }) => {
    const res = await researcher.fetch(
      `https://news.example/search?q=${encodeURIComponent(topic)}`,
    );
    return await res.json();
  },
});

const draft = tool({
  description: 'Save a draft article in the internal CMS. Returns the draft ID.',
  parameters: z.object({
    title: z.string(),
    content: z.string(),
  }),
  execute: async ({ title, content }) => {
    const res = await writer.fetch('https://cms.example/drafts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, content }),
    });
    return await res.json();
  },
});

const audit = tool({
  description: 'List recent audit-log entries from internal services. Useful for compliance reviews.',
  parameters: z.object({
    since: z.string().describe('ISO 8601 timestamp'),
  }),
  execute: async ({ since }) => {
    const res = await auditor.fetch(
      `https://audit.example/logs?since=${encodeURIComponent(since)}`,
    );
    return await res.json();
  },
});

// ─────────────────────────────────────────────────────────────────────────
// The LLM gets all three tools. Each invocation goes out under a different
// passport, with a different scope, that destinations can independently
// authorize or reject.
// ─────────────────────────────────────────────────────────────────────────

async function main() {
  const result = streamText({
    model: openai('gpt-4o-mini'),
    system:
      'You are a content operations agent. Coordinate the available tools to research, draft, and audit as needed.',
    messages: [
      {
        role: 'user',
        content:
          'Research recent AI safety news, draft a brief summary article, then audit any internal writer agents that have published in the last 24 hours.',
      },
    ],
    tools: { research, draft, audit },
    maxToolRoundtrips: 5,
  });

  for await (const chunk of result.textStream) {
    process.stdout.write(chunk);
  }
  process.stdout.write('\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
