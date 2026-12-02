import sql from 'mssql';
import { env } from '../config/env';

/**
 * Single shared connection pool for the existing `hardvostore` database.
 * The backend NEVER issues DDL (CREATE/ALTER/DROP/TRUNCATE). All statements are parameterised.
 */
const pool = new sql.ConnectionPool({
  server: env.DB_SERVER,
  port: env.DB_PORT,
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  pool: { max: 10, min: 0, idleTimeoutMillis: 30_000 },
  options: {
    encrypt: env.DB_ENCRYPT,
    trustServerCertificate: env.DB_TRUST_SERVER_CERT,
  },
});

let connecting: Promise<sql.ConnectionPool> | null = null;
export function getPool(): Promise<sql.ConnectionPool> {
  if (pool.connected) return Promise.resolve(pool);
  if (!connecting) {
    connecting = pool.connect().catch(err => {
      connecting = null;
      throw err;
    });
  }
  return connecting;
}

export type Params = Record<string, unknown>;

/** Infer an mssql type from a JS value so callers can pass plain objects. */
function bind(req: sql.Request, params: Params) {
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined || value === null) req.input(name, sql.NVarChar, null);
    else if (typeof value === 'number') {
      if (Number.isInteger(value) && Math.abs(value) <= 2_147_483_647) req.input(name, sql.Int, value);
      else req.input(name, sql.Decimal(18, 4), value);
    } else if (typeof value === 'boolean') req.input(name, sql.Bit, value);
    else if (value instanceof Date) req.input(name, sql.DateTime, value);
    else req.input(name, sql.NVarChar(sql.MAX), String(value));
  }
  return req;
}

export interface Db {
  query<T = any>(text: string, params?: Params): Promise<T[]>;
  one<T = any>(text: string, params?: Params): Promise<T | undefined>;
  exec(text: string, params?: Params): Promise<number>;
}

function makeDb(newRequest: () => sql.Request): Db {
  return {
    async query<T>(text: string, params: Params = {}) {
      const r = await bind(newRequest(), params).query(text);
      return r.recordset as T[];
    },
    async one<T>(text: string, params: Params = {}) {
      const r = await bind(newRequest(), params).query(text);
      return (r.recordset?.[0] as T) ?? undefined;
    },
    async exec(text: string, params: Params = {}) {
      const r = await bind(newRequest(), params).query(text);
      return r.rowsAffected.reduce((a, b) => a + b, 0);
    },
  };
}

/** Run against the pool (auto-commit). */
export const db: Db = {
  async query(text, params) {
    const p = await getPool();
    return makeDb(() => p.request()).query(text, params);
  },
  async one(text, params) {
    const p = await getPool();
    return makeDb(() => p.request()).one(text, params);
  },
  async exec(text, params) {
    const p = await getPool();
    return makeDb(() => p.request()).exec(text, params);
  },
};

/** Run `fn` inside one transaction; commits on success, rolls back on any error. */
export async function withTx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
  const p = await getPool();
  const tx = new sql.Transaction(p);
  await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
  try {
    const out = await fn(makeDb(() => new sql.Request(tx)));
    await tx.commit();
    return out;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      /* already rolled back by SQL Server */
    }
    throw err;
  }
}

/** Build "@p0,@p1,..." for IN-lists and add the values to `params`. */
export function inList(prefix: string, values: number[], params: Params): string {
  if (values.length === 0) return 'NULL';
  return values
    .map((v, i) => {
      params[`${prefix}${i}`] = v;
      return `@${prefix}${i}`;
    })
    .join(',');
}
