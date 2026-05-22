/**
 * Research agent — LangChain JS + AgentPKI.
 *
 * Uses LangGraph's createReactAgent. The AgentPKI client is captured in
 * closure and used inside the tool's execute function.
 *
 *   OPENAI_API_KEY=sk-... node --import tsx research-agent.ts
 */

import { ChatOpenAI } from '@langchain/openai';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { AgentPKI, generateKeyPair, signPassport, util } from '@agentpki/sdk';

const { privateKey } = generateKeyPair();
const apClient = new AgentPKI({
  passportProvider: () => {
    const now = Math.floor(Date.now() / 1000);
    return {
      token: signPassport(
        {
          v: 1,
          iss: 'langchain-demo.example',
          sub: 'agent:langchain-demo/researcher',
          iat: now,
          exp: now + 3600,
          jti: util.randomHex(16),
          tier: 1,
          scope: ['read:articles', 'read:public-data'],
        },
        { privateKey, kid: 'langchain-demo-q2' },
      ),
      cnfPrivateKey: privateKey,
    };
  },
  mode: 'B',
});

const fetchArticle = tool(
  async ({ url }: { url: string }) => {
    const res = await apClient.fetch(url);
    return await res.text();
  },
  {
    name: 'fetchArticle',
    description: 'Fetch the full text of an article from a URL.',
    schema: z.object({
      url: z.string().url().describe('The article URL to fetch'),
    }),
  },
);

const llm = new ChatOpenAI({ model: 'gpt-4o-mini' });
const agent = createReactAgent({ llm, tools: [fetchArticle] });

async function main() {
  const result = await agent.invoke({
    messages: [
      {
        role: 'user',
        content:
          'Please fetch and summarize this article in 3 sentences: https://example.com/articles/agentpki-launches',
      },
    ],
  });
  const last = result.messages[result.messages.length - 1];
  console.log(typeof last.content === 'string' ? last.content : JSON.stringify(last.content));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
