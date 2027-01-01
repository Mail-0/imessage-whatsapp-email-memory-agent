import { parseIdentity } from './identity'
import { CustomerMemory } from './memory'

const args = process.argv.slice(2)
const identities = args.map(parseIdentity).filter((identity) => identity !== null)
if (identities.length < 2 || identities.length !== args.length) {
  throw new Error('Pass at least two independently verified channel:address values')
}

const memory = new CustomerMemory(process.env.MEMORY_DB_PATH || 'customer-memory.sqlite')
try {
  memory.linkVerified(identities)
  console.log('Verified identities now share a customer profile.')
} finally {
  memory.close()
}
