# Shared customer memory across iMessage, WhatsApp and email with Keiki

Use Keiki to connect iMessage, WhatsApp and email to one self-hosted TypeScript agent that remembers customer preferences across verified addresses.

Keiki is infrastructure for conversational agents. It connects the lines and delivers replies in the thread that received the question. You run the Bun server, use your own model key and keep the SQLite database on your own storage. Learn more about the [iMessage API](https://onkeiki.com/imessage-api), the [AI agent builder](https://onkeiki.com/ai-agent-builder) and the [Keiki docs](https://onkeiki.com/docs).

## How do I connect my channels?

1. Install [Bun](https://bun.sh), then run `bun install --frozen-lockfile` and `cp .env.example .env`.
2. In Keiki, create an agent with an [external push harness](https://onkeiki.com/docs/external-harness) and set its dispatch URL to `https://your-host.example/keiki/turn`. Attach an iMessage line, a WhatsApp Business number and an existing AgentMail inbox from [Channels](https://onkeiki.com/docs/channels). For reproducible setup, see the SDK option below.
3. Generate the agent's external harness signing secret in Keiki. Set `KEIKI_AGENT_ID`, `KEIKI_SIGNING_SECRET` and `OPENAI_API_KEY` in your host's environment. Set `AGENTMAIL_INBOX_ID`, `AGENTMAIL_INBOX_ADDRESS`, `AGENTMAIL_REGION` and an AgentMail API key with read access to that inbox. Use the same inbox in Keiki and on the server. The Keiki deployment key and WhatsApp configuration belong on the provisioning machine, not the runtime.
4. Run `bun run start` on a persistent host with HTTPS forwarding to the configured port. Mount a durable, private volume and set `MEMORY_DB_PATH` to a file on it. Use one instance per Keiki agent and one database per instance. `GET /health` checks that the server is running.

### Can I provision the connection with the SDK?

`bun run deploy` uses `createKeiki` and `@onkeiki/agents/channels` to configure the external harness and attach the channels in one deployment. Set the values in the second block of `.env.example` with an organization key scoped for `deployments:write` and your own WhatsApp Business app credentials. Use an existing, accessible AgentMail inbox. The script prints the agent ID and channel statuses. Attaching an iMessage line may require payment; check the status before testing. Run either this command or the dashboard setup, not both for different agents.

For `Agent.create` deployments, set `harness: { type: 'external', connectivity: 'push', dispatchUrl }` and use `agent.sync()` rather than `agent.serve()`. Keep the harness field on every sync. Import optional plugins by subpath, such as `@onkeiki/agents-plugins/steering`, not from a barrel. See the [SDK lifecycle](https://onkeiki.com/docs/sdk) and [external harness guide](https://onkeiki.com/docs/external-harness) for setup. This starter does not require any optional plugins or hosted memory.

## How do I link a customer's addresses?

Verify the customer controls each address through your own authenticated account or staff process. Then run the link command on the server against the same `MEMORY_DB_PATH`:

```sh
bun run link 'imessage:+12025550123' 'whatsapp:12025550123@s.whatsapp.net' 'email:dana@example.com'
```

For an iMessage Apple ID, use `imessage:dana@example.com` instead of the phone number. Use a WhatsApp country code, not a local number. A number or address appearing on multiple channels does not link them automatically. Do not run the command until you have verified every address; linking combines existing profiles, including saved history. Do not link shared, reassigned or unverified addresses.

## How do I test the starter?

```sh
bun run typecheck
bun test
```

For a live check, use your connected lines and linked test addresses. Text “Please remember that I prefer delivery after noon” over iMessage, ask “When do I prefer delivery?” over WhatsApp, then ask the same question by email. The replies should stay in their original threads. Text from an unlinked test address and check that it cannot recall that preference. To check native iMessage delivery, ask the agent to add a like tapback and look for it on that bubble. Check the Keiki turn trace for the delivery outcomes.

## FAQ

### Does the original message move to another channel?

No. The agent stores a bounded excerpt of each eligible turn locally and can look it up for a linked address. Keiki uses the current turn's delivery route. In-turn replies and tapbacks use the signed turn's REST client. For independent sends outside a turn, use `createMessagingClient` from `@onkeiki/agents/messaging` with a scoped key and a conversation ID from your own system.

### Why didn't an email get a reply?

The server looks up the exact inbound message in the configured AgentMail inbox. It requires a DMARC pass, the expected sender and thread, a single recipient (your inbox), and no CC, BCC or alternate reply destination. Failures do not open customer memory. DMARC authenticates a sending domain, not an individual mailbox, so do not use this starter's links as proof of identity for account actions.

### Can the agent link a phone number written in an email?

No. The model's tools can only read and write the current customer's memory. Only an operator can link addresses. Group turns, unsupported channels and held-back test turns do not access personal memory.

### What should I keep out of this database?

Test with non-sensitive support information. SQLite stores conversation excerpts in plaintext, including what a customer types, regardless of whether the customer explicitly saves a preference. Put the database and backups on encrypted storage with restricted access, and set your own deletion and retention policy before collecting real customer data. Only recent entries are returned to the model; older entries are not automatically deleted. The model provider receives the messages and any recalled details used for a reply.
