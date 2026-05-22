/**
 * Multi-agent example — multiple AgentPKI identities in a LangChain JS app.
 *
 *   OPENAI_API_KEY=sk-... node --import tsx multi-agent.ts
 */

import { ChatOpenAI } from '@langchain/openai';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { createReactAgent } from '@langchain/langgraph/prebuilt';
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
            iss: 'langchain-multi.example',
            sub,
            iat: now,
            exp: now + 600,
            jti: util.randomHex(16),
            tier: 1,
            scope,
          },
          { privateKey, kid: 'langchain-multi-q2' },
        ),
        cnfPrivateKey: privateKey,
      };
    },
    mode: 'B',
  });
}

const researcherClient = makeApClient('agent:langchain-multi/researcher', ['read:articles']);
const writerClient = makeApClient('agent:langchain-multi/writer', ['write:drafts']);

const research = tool(
  async ({ topic }: { topic: string }) => {
    const res = await researcherClient.fetch(
      `https://news.example/search?q=${encodeURIComponent(topic)}`,
    );
    return await res.text();
  },
  {
    name: 'research',
    description: 'Search the news for articles on a topic.',
    schema: z.object({ topic: z.string() }),
  },
);

const draft = tool(
  async ({ title, body }: { title: string; body: string }) => {
    const res = await writerClient.fetch('https://cms.example/drafts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, body }),
    });
    return await res.text();
  },
  {
    name: 'draft',
    description: 'Save a draft article to the CMS.',
    schema: z.object({
      title: z.string(),
      body: z.string(),
    }),
  },
);

const llm = new ChatOpenAI({ model: 'gpt-4o-mini' });
const agent = createReactAgent({ llm, tools: [research, draft] });

async function main() {
  const result = await agent.invoke({
    messages: [
      {
        role: 'user',
        content:
          'Research recent AI safety news, then draft a brief 200-word summary article from the results.',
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
