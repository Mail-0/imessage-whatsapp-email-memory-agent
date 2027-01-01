import { Database } from 'bun:sqlite'
import { randomUUID } from 'node:crypto'
import type { Channel, Identity } from './identity'

type FactKind = 'fact' | 'preference'

type Fact = {
  kind: FactKind
  label: string
  value: string
}

type Entry = {
  key: string
  channel: Channel
  role: 'customer' | 'assistant'
  text: string
}

export class CustomerMemory {
  private readonly db: Database

  constructor(path: string) {
    this.db = new Database(path, { strict: true })
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS identities (
        channel TEXT NOT NULL, address TEXT NOT NULL, profile TEXT NOT NULL,
        PRIMARY KEY (channel, address)
      );
      CREATE TABLE IF NOT EXISTS facts (
        profile TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL,
        value TEXT NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (profile, kind, label)
      );
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, profile TEXT NOT NULL,
        channel TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS history_profile ON history (profile, id);
    `)
  }

  private resolve(identity: Identity): string {
    this.db.run(
      'INSERT OR IGNORE INTO identities (channel, address, profile) VALUES (?, ?, ?)',
      [identity.channel, identity.address, randomUUID()],
    )
    const row = this.db.query<{ profile: string }, [string, string]>(
      'SELECT profile FROM identities WHERE channel = ? AND address = ?',
    ).get(identity.channel, identity.address)
    if (!row) throw new Error('Could not resolve customer profile')
    return row.profile
  }

  linkVerified(identities: readonly Identity[]): void {
    const [first, ...aliases] = identities
    if (!first || aliases.length === 0) throw new Error('Provide at least two verified identities')
    this.db.transaction(() => {
      const profile = this.resolve(first)
      for (const alias of aliases) {
        const other = this.resolve(alias)
        if (other === profile) continue
        this.db.run(`
          INSERT INTO facts (profile, kind, label, value, updated_at)
          SELECT ?, kind, label, value, updated_at FROM facts WHERE profile = ?
          ON CONFLICT (profile, kind, label) DO UPDATE SET
            value = excluded.value, updated_at = excluded.updated_at
          WHERE excluded.updated_at > facts.updated_at
        `, [profile, other])
        this.db.run('DELETE FROM facts WHERE profile = ?', [other])
        this.db.run('UPDATE history SET profile = ? WHERE profile = ?', [profile, other])
        this.db.run('UPDATE identities SET profile = ? WHERE profile = ?', [profile, other])
      }
    }).immediate()
  }

  remember(identity: Identity, fact: Fact): void {
    this.db.transaction(() => {
      this.db.run(`
        INSERT INTO facts (profile, kind, label, value, updated_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (profile, kind, label) DO UPDATE SET
          value = excluded.value, updated_at = excluded.updated_at
      `, [this.resolve(identity), fact.kind, fact.label.trim().toLowerCase(), fact.value.trim(), Date.now()])
    }).immediate()
  }

  record(identity: Identity, entry: Entry): void {
    this.db.transaction(() => {
      this.db.run('INSERT OR IGNORE INTO history (key, profile, channel, role, text) VALUES (?, ?, ?, ?, ?)',
        [entry.key, this.resolve(identity), entry.channel, entry.role, entry.text.slice(0, 2_000)])
    }).immediate()
  }

  recall(identity: Identity) {
    return this.db.transaction(() => {
      const profile = this.resolve(identity)
      const facts = this.db.query<Fact, [string]>(
        'SELECT kind, label, value FROM facts WHERE profile = ? ORDER BY updated_at DESC, rowid DESC LIMIT 20',
      ).all(profile)
      const history = this.db.query<Omit<Entry, 'key'>, [string]>(
        'SELECT channel, role, text FROM history WHERE profile = ? ORDER BY id DESC LIMIT 10',
      ).all(profile).reverse()
      return { facts, history }
    }).immediate()
  }

  close(): void {
    this.db.close()
  }
}
