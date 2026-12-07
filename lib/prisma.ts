import { PrismaClient } from '@/app/generated/prisma/client'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import path from 'path'

const DB_PATH = process.env.DATABASE_PATH ?? path.resolve(process.cwd(), 'prisma/dev.db')

function createPrismaClient() {
  // Prisma 7 adapter-better-sqlite3 takes { url } config, not a Database instance
  const adapter = new PrismaBetterSqlite3({ url: DB_PATH, timeout: 10000 })
  return new PrismaClient({ adapter } as any)
}

declare global {
  // eslint-disable-next-line no-var
  var __prisma: ReturnType<typeof createPrismaClient> | undefined
}

// Singleton — reuse in development to avoid exhausting connections
const prisma = globalThis.__prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma
}

export { prisma }
export default prisma
