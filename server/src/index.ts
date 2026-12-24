import { mkdir } from 'node:fs/promises'
import { buildApp } from './app.js'
import { openDb } from './db.js'
import { seed } from './seed.js'

await mkdir('data', { recursive: true })
const db = await openDb('data/pglite')
await seed(db)
const app = await buildApp(db)
const port = Number(process.env.PORT ?? 3001)
const host = process.env.HOST ?? '127.0.0.1'
await app.listen({ port, host })
console.log(`Актив ТАК: http://${host}:${port}`)
