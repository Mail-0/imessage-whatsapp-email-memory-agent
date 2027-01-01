import { createOpenAI } from '@ai-sdk/openai'
import { generateText, stepCountIs } from 'ai'
import { createMemoryAgent } from './agent'
import { emailRegion, required } from './config'
import { createEmailVerifier } from './email'
import { CustomerMemory } from './memory'
import { createWebhook } from './webhook'

const signingSecret = required('KEIKI_SIGNING_SECRET')
const agentId = required('KEIKI_AGENT_ID')
const openai = createOpenAI({ apiKey: required('OPENAI_API_KEY') })
const model = openai(process.env.OPENAI_MODEL || 'gpt-4.1-mini')
const verifyEmail = createEmailVerifier({
  apiKey: required('AGENTMAIL_API_KEY'),
  inboxId: required('AGENTMAIL_INBOX_ID'),
  address: required('AGENTMAIL_INBOX_ADDRESS'),
  region: emailRegion(),
})
const memory = new CustomerMemory(process.env.MEMORY_DB_PATH || 'customer-memory.sqlite')
const onTurn = createMemoryAgent({
  memory,
  verifyEmail,
  generate: async (input) => {
    const result = await generateText({ ...input, model, stopWhen: stepCountIs(6) })
    return result.text
  },
})

const server = Bun.serve({
  port: Number(process.env.PORT || '3000'),
  maxRequestBodySize: 2 * 1024 * 1024,
  fetch: createWebhook(signingSecret, agentId, onTurn),
})
console.log(`Customer memory agent listening on port ${server.port}`)
