import { createKeikiHandler } from '@onkeiki/ai-sdk'

type Options = Parameters<typeof createKeikiHandler>[0]

export function createWebhook(signingSecret: string, agentId: string, onTurn: Options['onTurn'], waitUntil?: Options['waitUntil']) {
  const handleTurn = createKeikiHandler({
    signingSecret: (identity) => identity.agentId === agentId ? signingSecret : undefined,
    onTurn,
    waitUntil,
  })
  return (request: Request) => {
    const path = new URL(request.url).pathname
    if (path === '/health' && request.method === 'GET') return new Response('ok')
    if (path !== '/keiki/turn') return new Response('Not found', { status: 404 })
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } })
    return handleTurn(request)
  }
}
