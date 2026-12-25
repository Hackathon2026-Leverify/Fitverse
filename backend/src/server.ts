import { existsSync } from 'node:fs';
import { buildApp } from './app.ts';
import { loadConfig } from './lib/config.ts';
import { migrate, openLocal, openPostgres } from './lib/db.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadConfig();
if (!config.databaseUrl) console.log(`Using the local database in ${config.localDbDir}. The first start takes about 20 seconds.`);
const db = config.databaseUrl ? await openPostgres(config.databaseUrl) : await openLocal({ dir: config.localDbDir });
if (!config.production) await migrate(db); // in production, run "npm run migrate" as its own step
const { app } = await buildApp({ db, config, logger: { level: 'info', serializers: { req: (r: any) => ({ method: r.method, path: r.url.split('?')[0] }) } } }); // no query strings: they can hold a location
await app.listen({ host: config.host, port: config.port });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await app.close(); await db.close(); process.exit(0); });
