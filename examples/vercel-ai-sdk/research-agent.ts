/**
 * Research agent — Vercel AI SDK + AgentPKI.
 *
 * The agent fetches articles from any URL the LLM names. Every outbound
 * fetch is automatically signed with an AgentPKI passport, so the
 * destination site's bot-defense vendor can verify the agent's identity
 * and capability scope before serving content.
 *
 * Setup:
 *   npm install ai @ai-sdk/openai zod @agentpki/sdk tsx
 *   export OPENAI_API_KEY=sk-...
 *   node --import tsx research-agent.ts
 */

import { streamText, tool } from 'ai';
import { openai } from '@ai-sdk/openai';
import { z } from 'zod';
import {
  AgentPKI,
  generateKeyPair,
  signPassport,
  util,
} from '@agentpki/sdk';

// ─────────────────────────────────────────────────────────────────────────
// 1. Set up the agent's cryptographic identity.
//
// In production this would call your company's HSM-backed mint endpoint.
// For local exploration we generate a keypair and self-mint.
// ─────────────────────────────────────────────────────────────────────────

const { privateKey } = generateKeyPair();

const agent = new AgentPKI({
  passportProvider: () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signPassport(
      {
        v: 1,
        iss: 'research-co.example',
        sub: 'agent:research-co/researcher-v1',
        iat: now,
        exp: now + 3600,
        jti: util.randomHex(16),
        tier: 1,
        scope: ['read:articles', 'read:public-data'],
      },
      { privateKey, kid: 'research-co-q2' },
    );
    return { token, cnfPrivateKey: privateKey };
  },
  mode: 'B', // RFC 9421 HTTP Message Signatures
});

// ─────────────────────────────────────────────────────────────────────────
// 2. Define tools the LLM can call. The fetch inside execute() is signed.
// ─────────────────────────────────────────────────────────────────────────

const fetchArticle = tool({
  description:
    'Fetch the full text of an article from any web URL. Returns the article body or an error.',
  parameters: z.object({
    url: z.string().url().describe('The article URL to fetch'),
  }),
  execute: async ({ url }) => {
    // ── agent.fetch is a drop-in replacement for fetch().
    //    It attaches the AgentPKI passport and (in mode B) an RFC 9421 signature.
    const res = await agent.fetch(url, {
      headers: { 'user-agent': 'research-co/researcher-v1 (+https://research-co.example)' },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, url };
    }
    const text = await res.text();
    return { ok: true, url, length: text.length, content: text.slice(0, 4000) };
  },
});

// ─────────────────────────────────────────────────────────────────────────
// 3. Wire into Vercel AI SDK. From the model's perspective, this is a
//    perfectly ordinary tool — the signing is invisible to it.
// ─────────────────────────────────────────────────────────────────────────

async function main() {
  const result = streamText({
    model: openai('gpt-4o-mini'),
    system:
      'You are a research assistant. When the user asks about a URL, use the fetchArticle tool to fetch it, then summarize the content in 3 sentences.',
    messages: [
      {
        role: 'user',
        content:
          'Please summarize this article: https://example.com/articles/agent-pki-launches',
      },
    ],
    tools: { fetchArticle },
    maxToolRoundtrips: 2,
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
