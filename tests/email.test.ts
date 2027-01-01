import { expect, test } from 'bun:test'
import { createEmailVerifier } from '../src/email'

const identity = { channel: 'email', address: 'dana@example.com' } as const
const envelope = { inboxId: 'inbox/example', threadId: 'thread-1' }
const inbox = { apiKey: 'test-key', inboxId: envelope.inboxId, address: 'agent@example.org', region: 'eu' } as const
const signal = new AbortController().signal
const verifiedMessage = {
  inbox_id: envelope.inboxId,
  thread_id: envelope.threadId,
  message_id: 'id/1',
  from: 'Dana <dana@example.com>',
  to: [inbox.address],
  authentication_results: { dmarc: 'pass' },
}

test('verifies the exact signed-turn message against the configured inbox', async () => {
  const verify = createEmailVerifier(inbox, async (url, init) => {
    expect(url).toBe('https://api.agentmail.eu/v0/inboxes/inbox%2Fexample/messages/id%2F1')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-key')
    return Response.json(verifiedMessage)
  })
  expect(await verify(identity, envelope, ['id/1'], signal)).toBe(true)
  expect(await verify(identity, envelope, [], signal)).toBe(false)
  expect(await verify(identity, { ...envelope, inboxId: 'other' }, ['id/1'], signal)).toBe(false)
})

test('does not trust a spoofed sender, extra recipient, redirected reply, or mismatched thread', async () => {
  const unsafe = [
    { authentication_results: { dmarc: 'fail' } },
    { authentication_results: undefined },
    { cc: ['other@example.com'] },
    { to: [inbox.address, 'other@example.com'] },
    { reply_to: ['other@example.com'] },
    { from: 'other@example.com' },
    { thread_id: 'other-thread' },
  ]
  for (const change of unsafe) {
    const verify = createEmailVerifier(inbox, async () => Response.json({ ...verifiedMessage, ...change }))
    expect(await verify(identity, envelope, ['id/1'], signal)).toBe(false)
  }
  const verify = createEmailVerifier(inbox, async () => new Response(null, { status: 503 }))
  await expect(verify(identity, envelope, ['id/1'], signal)).rejects.toThrow('AgentMail verification unavailable (503)')
})
