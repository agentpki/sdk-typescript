/**
 * Research agent — Cloudflare Agents SDK + AgentPKI.
 *
 * Agent is a Durable Object subclass. The AgentPKI client is captured on
 * the instance; every outbound fetch via this.agentpki.fetch() carries a
 * signed passport. Each DO instance can hold its own AgentPKI identity.
 *
 * Deploy:
 *   wrangler deploy
 *
 * Call (after deploy):
 *   curl -X POST https://<worker>.workers.dev/agents/research-agent/my-instance/fetch \
 *     -H 'content-type: application/json' \
 *     -d '{"target": "https://example.com/articles/hello"}'
 */

import { Agent, type AgentNamespace, routeAgentRequest } from 'agents';
import { AgentPKI, generateKeyPair, signPassport, util } from '@agentpki/sdk';

export type Env = {
  ResearchAgent: AgentNamespace<ResearchAgent>;
};

export type State = {
  fetches: Array<{ url: string; bytes: number; at: number }>;
};

// In production: load privateKey from env.AGENTPKI_PRIVATE_KEY (a Worker Secret).
const { privateKey } = generateKeyPair();

export class ResearchAgent extends Agent<Env, State> {
  initialState: State = { fetches: [] };

  // One AgentPKI client per Durable Object instance, sub is the agent's name
  private agentpki = new AgentPKI({
    passportProvider: () => {
      const now = Math.floor(Date.now() / 1000);
      return {
        token: signPassport(
          {
            v: 1,
            iss: 'cf-agent-demo.example',
            sub: `agent:cf-agent-demo/${this.name}`,
            iat: now,
            exp: now + 600,
            jti: util.randomHex(16),
            tier: 1,
            scope: ['read:articles', 'read:public-data'],
          },
          { privateKey, kid: 'cf-agent-demo-q2' },
        ),
        cnfPrivateKey: privateKey,
      };
    },
    mode: 'B',
  });

  async fetchArticle(url: string): Promise<{ url: string; bytes: number; content: string }> {
    const res = await this.agentpki.fetch(url);
    const content = await res.text();

    // Persist the fetch event in the DO's state — visible across requests
    this.setState({
      fetches: [
        ...this.state.fetches,
        { url, bytes: content.length, at: Math.floor(Date.now() / 1000) },
      ],
    });

    return { url, bytes: content.length, content: content.slice(0, 4000) };
  }

  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === 'POST' && url.pathname.endsWith('/fetch')) {
      const body = (await req.json()) as { target: string };
      const result = await this.fetchArticle(body.target);
      return Response.json(result);
    }

    if (req.method === 'GET' && url.pathname.endsWith('/history')) {
      return Response.json(this.state);
    }

    return new Response('Not found', { status: 404 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return (
      (await routeAgentRequest(request, env)) ??
      new Response(
        'Routes: POST /agents/research-agent/<id>/fetch  |  GET /agents/research-agent/<id>/history',
        { status: 400 },
      )
    );
  },
};
