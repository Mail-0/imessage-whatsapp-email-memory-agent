import { z } from 'zod'
import { normalizeIdentity, type Identity } from './identity'

type Inbox = {
  apiKey: string
  inboxId: string
  address: string
  region: 'us' | 'eu'
}

const inboundEmail = z.object({
  inbox_id: z.string(),
  thread_id: z.string(),
  message_id: z.string(),
  from: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()).optional(),
  bcc: z.array(z.string()).optional(),
  reply_to: z.array(z.string()).optional(),
  authentication_results: z.object({ dmarc: z.literal('pass') }),
})

function mailbox(value: string): string | undefined {
  const address = value.trim().match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? value
  return normalizeIdentity('email', address)?.address
}

export function createEmailVerifier(inbox: Inbox, fetchMessage: (url: string, init: RequestInit) => Promise<Response> = fetch) {
  const base = inbox.region === 'eu' ? 'https://api.agentmail.eu' : 'https://api.agentmail.to'
  const inboxAddress = mailbox(inbox.address)
  if (!inboxAddress) throw new Error('Invalid AGENTMAIL_INBOX_ADDRESS')
  return async (identity: Identity, envelope: Readonly<Record<string, unknown>>, messageIds: string[], signal: AbortSignal) => {
    if (envelope.inboxId !== inbox.inboxId || !messageIds.length) return false
    for (const messageId of messageIds) {
      const response = await fetchMessage(
        `${base}/v0/inboxes/${encodeURIComponent(inbox.inboxId)}/messages/${encodeURIComponent(messageId)}`,
        {
          headers: { Authorization: `Bearer ${inbox.apiKey}` },
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
        },
      )
      if (!response.ok) throw new Error(`AgentMail verification unavailable (${response.status})`)
      const parsed = inboundEmail.safeParse(await response.json())
      if (!parsed.success) return false
      const message = parsed.data
      if (message.inbox_id !== inbox.inboxId || message.thread_id !== envelope.threadId
        || message.message_id !== messageId || mailbox(message.from) !== identity.address
        || message.to.length !== 1 || mailbox(message.to[0] ?? '') !== inboxAddress
        || message.cc?.length || message.bcc?.length
        || message.reply_to?.some((address) => mailbox(address) !== identity.address)) return false
    }
    return true
  }
}
