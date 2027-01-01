import { createKeiki } from '@onkeiki/agents'
import { email, imessage, whatsapp } from '@onkeiki/agents/channels'
import { emailRegion, required } from './config'

const dispatchUrl = new URL(required('KEIKI_DISPATCH_URL'))
if (dispatchUrl.protocol !== 'https:' || dispatchUrl.pathname !== '/keiki/turn') {
  throw new Error('KEIKI_DISPATCH_URL must be an HTTPS URL ending in /keiki/turn')
}

const keiki = createKeiki({
  id: process.env.KEIKI_DEPLOYMENT_ID || 'customer-memory',
  name: 'Customer Memory',
  apiKey: required('KEIKI_API_KEY'),
  harness: 'external',
  harnessConfig: { mode: 'push', dispatchUrl: dispatchUrl.href },
  channels: [
    imessage({ lines: 1 }),
    whatsapp({
      accessToken: required('WHATSAPP_ACCESS_TOKEN'),
      phoneNumberId: required('WHATSAPP_PHONE_NUMBER_ID'),
      appSecret: required('WHATSAPP_APP_SECRET'),
      verifyToken: required('WHATSAPP_VERIFY_TOKEN'),
    }),
    email({ mode: 'existing', inboxId: required('AGENTMAIL_INBOX_ID'), region: emailRegion() }),
  ],
})

const result = await keiki.deploy()
console.log(`Set KEIKI_AGENT_ID=${result.deployment.agent.id} on your server.`)
for (const channel of result.channels) console.log(`${channel.type}: ${channel.status}`)
