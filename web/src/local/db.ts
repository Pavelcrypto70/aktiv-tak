import { PGlite } from '@electric-sql/pglite'

export type QueryResult<T> = { rows: T[] }

export type Db = {
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<QueryResult<T>>
  exec: (sql: string) => Promise<void>
  tx: <T>(fn: (db: Db) => Promise<T>) => Promise<T>
}

function wrap(client: PGlite): Db {
  const db: Db = {
    async query(sql, params = []) {
      const result = await client.query(sql, params)
      return { rows: result.rows as never }
    },
    async exec(sql) {
      await client.exec(sql)
    },
    async tx(fn) {
      return client.transaction(async (tx) => {
        const inner: Db = {
          query: async (sql, params = []) => {
            const result = await tx.query(sql, params)
            return { rows: result.rows as never }
          },
          exec: async (sql) => {
            await tx.exec(sql)
          },
          tx: async (nested) => nested(inner),
        }
        return fn(inner)
      })
    },
  }
  return db
}

let ready: Promise<Db> | null = null

export function openDb() {
  if (!ready) {
    ready = (async () => {
      const client = new PGlite('idb://aktiv-tak-pages')
      await client.waitReady
      return wrap(client)
    })()
  }
  return ready
}
