import { migrate } from './scripts/migrate-db.mjs'
if (!process.env.DATABASE_PATH) throw new Error('DATABASE_PATH is required')
await migrate(process.env.DATABASE_PATH)
await import(process.argv[2] === 'worker' ? './worker.mjs' : './server.js')
