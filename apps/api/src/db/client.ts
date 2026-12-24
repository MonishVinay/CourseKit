import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

export interface QueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface DbPool extends DbClient {
  transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T>;
  execRaw(sql: string): Promise<void>;
  close(): Promise<void>;
  readonly dialect: 'pg' | 'pglite';
}

class Mutex {
  private queue: (() => void)[] = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => resolve(() => this.release()));
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next();
    } else {
      this.locked = false;
    }
  }
}

export function createDbPool(databaseUrl: string, repoRoot: string): DbPool {
  if (databaseUrl.startsWith('pglite://') || databaseUrl === 'pglite://:memory:') {
    const rawTarget = databaseUrl.slice('pglite://'.length);
    let pgLiteInstance: PGlite;

    if (rawTarget === ':memory:' || rawTarget === 'memory') {
      pgLiteInstance = new PGlite();
    } else {
      const resolvedPath = path.isAbsolute(rawTarget)
        ? rawTarget
        : path.resolve(repoRoot, rawTarget);
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
      pgLiteInstance = new PGlite(resolvedPath);
    }

    const mutex = new Mutex();

    const runQuery = async <T extends QueryResultRow = QueryResultRow>(
      sql: string,
      params: unknown[] = [],
    ): Promise<QueryResult<T>> => {
      const res = await pgLiteInstance.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    };

    return {
      dialect: 'pglite',
      async query<T extends QueryResultRow = QueryResultRow>(
        sql: string,
        params: unknown[] = [],
      ): Promise<QueryResult<T>> {
        const unlock = await mutex.acquire();
        try {
          return await runQuery<T>(sql, params);
        } finally {
          unlock();
        }
      },
      async transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
        const unlock = await mutex.acquire();
        try {
          await pgLiteInstance.exec('BEGIN');
          try {
            const txClient: DbClient = {
              query: runQuery,
              exec: async (sql: string) => {
                await pgLiteInstance.exec(sql);
              },
            };
            const result = await fn(txClient);
            await pgLiteInstance.exec('COMMIT');
            return result;
          } catch (err) {
            await pgLiteInstance.exec('ROLLBACK');
            throw err;
          }
        } finally {
          unlock();
        }
      },
      async exec(sql: string): Promise<void> {
        const unlock = await mutex.acquire();
        try {
          await pgLiteInstance.exec(sql);
        } finally {
          unlock();
        }
      },
      async execRaw(sql: string): Promise<void> {
        const unlock = await mutex.acquire();
        try {
          await pgLiteInstance.exec(sql);
        } finally {
          unlock();
        }
      },
      async close(): Promise<void> {
        await pgLiteInstance.close();
      },
    };
  }

  // Standard PostgreSQL Pool (Neon / Supabase / Docker / Local Postgres)
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  const wrapClient = (client: PoolClient): DbClient => ({
    async query<T extends QueryResultRow = QueryResultRow>(
      sql: string,
      params: unknown[] = [],
    ): Promise<QueryResult<T>> {
      const res = await client.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
  });

  return {
    dialect: 'pg',
    async query<T extends QueryResultRow = QueryResultRow>(
      sql: string,
      params: unknown[] = [],
    ): Promise<QueryResult<T>> {
      const res = await pool.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async transaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrapClient(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async execRaw(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
