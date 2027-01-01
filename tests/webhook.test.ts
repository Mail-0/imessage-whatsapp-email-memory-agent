import { expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import type { KeikiTurnContext } from '@onkeiki/ai-sdk'
import { createMemoryAgent } from '../src/agent'
import { CustomerMemory } from '../src/memory'
import { createWebhook } from '../src/webhook'

const secret = 'whsec_test-only'
const agentId = 'agent-1'
const apple = { channel: 'imessage', address: '+12025550103' } as const
const whatsapp = { channel: 'whatsapp', address: apple.address } as const
const email = { channel: 'email', address: 'dana@example.com' } as const

function signed(body: string, offset = 0) {
  const timestamp = Math.floor(Date.now() / 1_000) + offset
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
  return { 'Keiki-Signature': `t=${timestamp},v1=${signature}`, 'Content-Type': 'application/json' }
}

function dispatch(body: string, headers?: HeadersInit) {
  return new Request('http://localhost/keiki/turn', { method: 'POST', headers, body })
}

function payload(base: string, overrides: Partial<KeikiTurnContext['turn']> = {}): KeikiTurnContext['turn'] {
  return {
    type: 'keiki.turn',
    version: 1,
    turnId: 'turn-1',
    agentId,
    conversationId: 'conversation-1',
    heldBack: false,
    silent: false,
    quietLoop: false,
    channel: { channel: 'sms', userId: apple.address, isDirect: true },
    messages: [{ text: 'Can you use my usual delivery time?', messageId: 'inbound-1' }],
    history: [],
    context: {},
    instructions: '',
    keiki: { apiBase: base, turnUrl: `${base}/api/v1/turns/turn-1`, mcpUrl: `${base}/api/v1/harness/mcp` },
    deadline: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  }
}

test('rejects unsigned, tampered, stale and wrong-agent webhook requests', async () => {
  const secretHandler = createWebhook(secret, agentId, () => { throw new Error('must not run') })
  const body = JSON.stringify(payload('http://localhost'))
  expect((await secretHandler(dispatch(body))).status).toBe(401)
  expect((await secretHandler(dispatch(`${body} `, signed(body)))).status).toBe(401)
  expect((await secretHandler(dispatch(body, signed(body, -600)))).status).toBe(401)
  const otherAgent = JSON.stringify(payload('http://localhost', { agentId: 'agent-2' }))
  expect((await secretHandler(dispatch(otherAgent, signed(otherAgent)))).status).toBe(401)
})

test('runs signed turns once, recalls across channels, and settles Keiki delivery', async () => {
  const posts: unknown[] = []
  const pending: Promise<unknown>[] = []
  const platform = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const endpoint = new URL(request.url).pathname.split('/').at(-1)
      posts.push({ endpoint, body: await request.text() })
      expect(request.headers.get('Authorization')).toStartWith('Bearer kts1.')
      return Response.json(endpoint === 'messages' ? { ok: true, messageId: 'outbound-1' } : { ok: true })
    },
  })
  const memory = new CustomerMemory(':memory:')
  try {
    memory.linkVerified([apple, whatsapp, email])
    memory.remember(whatsapp, { kind: 'preference', label: 'Delivery', value: 'After noon' })
    let modelCalls = 0
    const agent = createMemoryAgent({
      memory,
      verifyEmail: async (_identity, envelope) => envelope.inboxId === 'owned-inbox',
      generate: async ({ messages, tools }) => {
        modelCalls++
        const lookup = await tools.lookup_customer_memory?.execute?.({}, { toolCallId: 'lookup', messages: [], context: {} })
        const result = lookup as ReturnType<CustomerMemory['recall']>
        expect(result.facts[0]?.value).toBe('After noon')
        if (tools.react_to_message?.execute) {
          const result = await tools.react_to_message.execute({ emoji: 'like' }, { toolCallId: 'tapback', messages: [], context: {} })
          expect(result).toEqual({ reacted: true })
        }
        expect(messages.some((message) => message.content === 'Unverified prior email')).toBe(false)
        return 'After noon works.'
      },
    })
    const webhook = createWebhook(secret, agentId, agent, (promise) => pending.push(promise))
    const body = JSON.stringify(payload(platform.url.origin))
    expect((await webhook(dispatch(body, signed(body)))).status).toBe(202)
    expect((await webhook(dispatch(body, signed(body)))).status).toBe(202)
    await Promise.all(pending.splice(0))
    expect(modelCalls).toBe(1)
    expect(posts).toContainEqual({
      endpoint: 'messages',
      body: JSON.stringify({ text: 'After noon works.', idempotencyKey: 'turn-1:reply', replyToMessageId: 'inbound-1' }),
    })
    expect(posts).toContainEqual({
      endpoint: 'actions',
      body: JSON.stringify({ action: 'react', messageId: 'inbound-1', emoji: 'like', idempotencyKey: 'turn-1:tapback' }),
    })
    expect(posts).toContainEqual({ endpoint: 'complete', body: JSON.stringify({ status: 'completed' }) })
    expect(memory.recall(whatsapp).history.map(({ role }) => role)).toEqual(['customer', 'assistant'])

    const ignored = [
      { heldBack: true },
      { channel: { channel: 'sms', channelId: 'group-1', userId: apple.address } },
      { channel: { channel: 'agentmail', userId: 'dana@example.com', inboxId: 'support' } },
      { messages: [] },
    ]
    for (const [index, overrides] of ignored.entries()) {
      const body = JSON.stringify(payload(platform.url.origin, { turnId: `ignored-${index}`, ...overrides }))
      expect((await webhook(dispatch(body, signed(body)))).status).toBe(202)
    }
    await Promise.all(pending.splice(0))
    expect(modelCalls).toBe(1)
    expect(memory.recall(whatsapp).history).toHaveLength(2)

    const emailBody = JSON.stringify(payload(platform.url.origin, {
      turnId: 'email-turn',
      conversationId: 'email-conversation',
      channel: { channel: 'agentmail', userId: email.address, inboxId: 'owned-inbox' },
      history: [{ role: 'user', content: 'Unverified prior email' }],
    }))
    expect((await webhook(dispatch(emailBody, signed(emailBody)))).status).toBe(202)
    await Promise.all(pending.splice(0))
    expect(modelCalls).toBe(2)
    expect(memory.recall(apple).history.map(({ channel }) => channel)).toEqual(['imessage', 'imessage', 'email', 'email'])
  } finally {
    platform.stop(true)
    memory.close()
  }
})
