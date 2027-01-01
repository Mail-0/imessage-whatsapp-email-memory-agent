export type Channel = 'imessage' | 'whatsapp' | 'email'

export type Identity = {
  channel: Channel
  address: string
}

const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/
const internationalPhone = /^\+[1-9]\d{6,14}$/

export function normalizeIdentity(channel: string, input: string): Identity | null {
  const address = input.trim()
  if (address.length > 254) return null
  if (channel === 'email' || channel === 'imessage') {
    if (emailPattern.test(address)) {
      const at = address.lastIndexOf('@')
      return { channel, address: address.slice(0, at) + address.slice(at).toLowerCase() }
    }
    if (channel === 'imessage' && internationalPhone.test(address)) return { channel, address }
  }
  if (channel === 'whatsapp') {
    const phone = address.match(/^\+?([1-9]\d{6,14})(?:@(?:s\.whatsapp\.net|c\.us))?$/i)?.[1]
    if (phone) return { channel, address: `+${phone}` }
  }
  return null
}

export function parseIdentity(value: string): Identity | null {
  const colon = value.indexOf(':')
  return colon < 0 ? null : normalizeIdentity(value.slice(0, colon), value.slice(colon + 1))
}
