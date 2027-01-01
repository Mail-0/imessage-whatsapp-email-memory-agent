import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseIdentity } from '../src/identity'
import { CustomerMemory } from '../src/memory'

const apple = { channel: 'imessage', address: 'dana@example.com' } as const
const whatsapp = { channel: 'whatsapp', address: '+12025550103' } as const
const email = { channel: 'email', address: 'dana@example.com' } as const

describe('customer identities', () => {
  test('normalizes provider addresses without inferring cross-channel links', () => {
    expect(parseIdentity('imessage:dana@EXAMPLE.COM')).toEqual(apple)
    expect(parseIdentity('imessage:+12025550103')).toEqual({ channel: 'imessage', address: '+12025550103' })
    expect(parseIdentity('whatsapp:12025550103@s.whatsapp.net')).toEqual(whatsapp)
    expect(parseIdentity('email:dana@EXAMPLE.COM')).toEqual(email)
    expect(parseIdentity('email:Dana+work@EXAMPLE.COM')).toEqual({ channel: 'email', address: 'Dana+work@example.com' })
  })

  test('rejects groups, local numbers and ambiguous inputs', () => {
    for (const value of ['whatsapp:1234567890@g.us', 'imessage:2025550103', 'email:Dana <dana@example.com>', 'slack:user', '']) {
      expect(parseIdentity(value)).toBeNull()
    }
  })
})

test('links verified aliases and preserves memory across processes and channels', () => {
  const directory = mkdtempSync(join(tmpdir(), 'keiki-memory-'))
  const path = join(directory, 'memory.sqlite')
  let memory = new CustomerMemory(path)
  try {
    memory.remember(apple, { kind: 'preference', label: 'Delivery time', value: 'After noon' })
    memory.record(whatsapp, { key: 'a', channel: 'whatsapp', role: 'customer', text: 'Please use the side door.' })
    memory.record(whatsapp, { key: 'a', channel: 'whatsapp', role: 'customer', text: 'duplicate' })
    expect(memory.recall(email)).toEqual({ facts: [], history: [] })
    memory.linkVerified([apple, whatsapp, email])
    memory.linkVerified([apple, whatsapp])
    memory.close()

    memory = new CustomerMemory(path)
    expect(memory.recall(email)).toEqual({
      facts: [{ kind: 'preference', label: 'delivery time', value: 'After noon' }],
      history: [{ channel: 'whatsapp', role: 'customer', text: 'Please use the side door.' }],
    })
    memory.remember(email, { kind: 'preference', label: 'delivery time', value: 'Before noon' })
    expect(memory.recall(apple).facts[0]?.value).toBe('Before noon')
    expect(() => memory.linkVerified([apple])).toThrow('at least two')
  } finally {
    memory.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
