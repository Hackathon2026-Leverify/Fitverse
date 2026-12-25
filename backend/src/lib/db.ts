import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

export type Row = Record<string, any>;
export interface Sql {
  many<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(text: string, params?: unknown[]): Promise<T | undefined>;
  /** Runs a query and returns how many rows it changed. */
  run(text: string, params?: unknown[]): Promise<number>;
}
export interface Db extends Sql {
  /** Everything inside commits together or not at all. Use only the handle passed in. */
  tx<T>(work: (t: Sql) => Promise<T>): Promise<T>;
  script(text: string): Promise<void>;
  close(): Promise<void>;
}

const wrap = (query: (text: string, params: unknown[]) => Promise<{ rows: any[]; count: number }>): Sql => ({
  many: async (text, params = []) => (await query(text, params)).rows,
  one: async (text, params = []) => (await query(text, params)).rows[0],
  run: async (text, params = []) => (await query(text, params)).count,
});

// Both drivers return the same JavaScript types: bigint and numeric as numbers, date as a 'YYYY-MM-DD' string.
const NUMERIC = [20, 1700], DATE = 1082;

export async function openPostgres(url: string, max = 10): Promise<Db> {
  const { default: pg } = await import('pg');
  const types = { getTypeParser: (oid: number, format?: any) => NUMERIC.includes(oid) ? Number : oid === DATE ? (v: string) => v : pg.types.getTypeParser(oid, format) };
  const pool = new pg.Pool({ connectionString: url, max, types: types as any });
  pool.on('error', error => console.error('Idle database connection failed:', error.message));
  const on = (c: any) => wrap(async (text, params) => { const r = await c.query(text, params); return { rows: r.rows, count: r.rowCount ?? 0 }; });
  return {
    ...on(pool),
    async tx(work) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await work(on(client));
        await client.query('commit');
        return result;
      } catch (error) { await client.query('rollback').catch(() => {}); throw error; } finally { client.release(); }
    },
    script: async text => { await pool.query(text); },
    close: () => pool.end(),
  };
}

/** PostgreSQL inside this process, for development and tests. One connection, so transactions run one at a time. */
export async function openLocal(options: { dir?: string; load?: Blob } = {}): Promise<Db & { dump(): Promise<Blob>; engine: import('@electric-sql/pglite').PGlite }> {
  const [{ PGlite }, { postgis }, { pg_trgm }] = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite-postgis'), import('@electric-sql/pglite/contrib/pg_trgm')]);
  if (options.dir) mkdirSync(options.dir, { recursive: true });
  const lite = await PGlite.create({ dataDir: options.dir, loadDataDir: options.load, extensions: { postgis, pg_trgm }, parsers: { 20: Number, 1700: Number, [DATE]: v => v } });
  const on = (c: any) => wrap(async (text, params) => { const r = await c.query(text, params); return { rows: r.rows, count: r.affectedRows ?? 0 }; });
  return {
    ...on(lite),
    tx: work => lite.transaction(t => work(on(t))) as Promise<any>,
    script: async text => { await lite.exec(text); },
    close: () => lite.close(),
    dump: () => lite.dumpDataDir('none'),
    engine: lite as any,
  };
}

export const migrationsDir = path.join(import.meta.dirname, '../../migrations');

export async function migrate(db: Db, dir = migrationsDir): Promise<string[]> {
  await db.script('create table if not exists schema_migrations (name text primary key, hash text not null, applied_at timestamptz not null default now())');
  const done = new Map((await db.many('select name, hash from schema_migrations')).map(r => [r.name, r.hash]));
  const applied: string[] = [];
  for (const name of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    const text = readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
    const hash = createHash('sha256').update(text).digest('hex');
    if (done.has(name)) {
      if (done.get(name) !== hash) throw new Error(`${name} has changed since it was applied. Add a new migration instead of editing an old one.`);
      continue;
    }
    // One script, so the file and its record commit together. The names and hashes are ours, not user input.
    await db.script(`begin;\n${text}\n;insert into schema_migrations (name, hash) values ('${name}', '${hash}');\ncommit;`).catch(async error => { await db.script('rollback').catch(() => {}); throw new Error(`${name}: ${error.message}`); });
    applied.push(name);
  }
  return applied;
}

export const isUniqueViolation = (error: any) => error?.code === '23505';
