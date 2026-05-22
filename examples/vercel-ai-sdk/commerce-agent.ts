/**
 * Commerce agent — Vercel AI SDK + AgentPKI Mode B (RFC 9421).
 *
 * Demonstrates body-signed HTTP requests for agent-initiated purchases.
 * In Mode B, the passport is bound to the specific request (method, URL,
 * body hash, timestamp) — so even if a passport leaks, attackers cannot
 * replay it for different purchase amounts.
 *
 * The agent has a SPECIFIC scope (`purchase:up-to-100usd`) that the
 * destination merchant verifies before completing the transaction.
 * Attempts above the cap are rejected at the verifier, not at the merchant.
 *
 * Setup:
 *   npm install ai @ai-sdk/openai zod @agentpki/sdk tsx
 *   export OPENAI_API_KEY=sk-...
 *   node --import tsx commerce-agent.ts
 */

import { streamText, tool } from 'ai';
import { openai } from '@ai-sdk/openai';
import { z } from 'zod';
import { AgentPKI, generateKeyPair, signPassport, util } from '@agentpki/sdk';

const { privateKey } = generateKeyPair();

// T2 KYB-verified agent with a bounded purchase scope.
// In production the scope and tier are issuer-asserted, not self-chosen.
const agent = new AgentPKI({
  passportProvider: () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signPassport(
      {
        v: 1,
        iss: 'shopper-co.example',
        sub: 'agent:shopper-co/checkout-v1',
        iat: now,
        exp: now + 300, // short-lived for high-value scopes
        jti: util.randomHex(16),
        tier: 2,
        scope: ['purchase:up-to-100usd'],
      },
      { privateKey, kid: 'shopper-co-q2' },
    );
    return { token, cnfPrivateKey: privateKey };
  },
  mode: 'B',
  signatureLifetimeSeconds: 60, // tighter window for commerce
});

const placeOrder = tool({
  description: 'Place a purchase order at the given merchant URL.',
  parameters: z.object({
    merchant: z.string().url().describe('The merchant\'s base URL'),
    item: z.string().describe('A short description of the item'),
    priceUsd: z
      .number()
      .positive()
      .max(100, 'Agent is scoped to purchases under $100')
      .describe('Total price in USD'),
  }),
  execute: async ({ merchant, item, priceUsd }) => {
    // The body is hashed and included in the signature base — tampering
    // with priceUsd in transit invalidates the signature.
    const body = JSON.stringify({
      item,
      priceUsd,
      currency: 'USD',
      idempotency_key: util.randomHex(16),
    });

    const res = await agent.fetch(`${merchant}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });

    if (!res.ok) {
      return { ok: false, status: res.status, body: await res.text() };
    }
    return { ok: true, ...((await res.json()) as object) };
  },
});

async function main() {
  const result = streamText({
    model: openai('gpt-4o-mini'),
    system:
      'You are a shopping assistant. Use the placeOrder tool when the user wants to buy something. Reject any request over $100.',
    messages: [
      {
        role: 'user',
        content:
          'Please order an "Acme Widget" for $42 from https://merchant.example.',
      },
    ],
    tools: { placeOrder },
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
