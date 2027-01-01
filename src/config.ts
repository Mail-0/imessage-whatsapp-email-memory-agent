export function required(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Set ${name} before running this command`)
  return value
}

export function emailRegion(): 'us' | 'eu' {
  const region = process.env.AGENTMAIL_REGION || 'us'
  if (region === 'us' || region === 'eu') return region
  throw new Error('AGENTMAIL_REGION must be us or eu')
}
