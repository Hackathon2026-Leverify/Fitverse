import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate, openLocal, openPostgres, type Db } from '../src/lib/db.ts';
import { seedReference, seedSample } from '../src/seed.ts';

// A migrated and seeded database, saved once and copied for each test file. The name changes when anything in it does.
const root = path.join(import.meta.dirname, '..'), hash = createHash('sha256');
for (const dir of ['migrations', 'seeds']) for (const f of readdirSync(path.join(root, dir)).sort()) hash.update(readFileSync(path.join(root, dir, f)));
for (const f of ['src/seed.ts', 'src/lib/db.ts', 'package-lock.json']) hash.update(readFileSync(path.join(root, f)));
const file = path.join(os.tmpdir(), 'fitverse-test', `${hash.digest('hex').slice(0, 16)}.tar`);

export async function templateDb(): Promise<Db> {
  if (!existsSync(file)) {
    const db = await openLocal(); await migrate(db); await seedReference(db); await seedSample(db);
    mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(`${file}.${process.pid}`, Buffer.from(await (await db.dump()).arrayBuffer())); renameSync(`${file}.${process.pid}`, file); await db.close();
  }
  const local = await openLocal({ load: new Blob([readFileSync(file)]) });
  if (process.env.TEST_DRIVER !== 'pg') return local;
  // The same database, reached over a network socket with the driver production uses. One connection, because every
  // connection to this test server shares one session. test/race.ts covers real parallel connections.
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  const server = new PGLiteSocketServer({ db: local.engine, port: 0, host: '127.0.0.1', maxConnections: 20 });
  await server.start();
  const db = await openPostgres(`postgres://postgres@${server.getServerConn()}/postgres?sslmode=disable`, 1);
  return { ...db, close: async () => { await db.close(); await server.stop(); await local.close(); } };
}
