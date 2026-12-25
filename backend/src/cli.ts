import { existsSync } from 'node:fs';
import { loadConfig } from './lib/config.ts';
import { audit } from './lib/audit.ts';
import { migrate, openLocal, openPostgres } from './lib/db.ts';
import { runJobs } from './domain/passport.ts';
import { seedReference, seedSample } from './seed.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const [command, argument] = process.argv.slice(2), config = loadConfig();
const db = config.databaseUrl ? await openPostgres(config.databaseUrl) : await openLocal({ dir: config.localDbDir });
try {
  if (command === 'migrate') console.log('Applied:', (await migrate(db)).join(', ') || 'nothing new');
  else if (command === 'seed-reference') { await seedReference(db); console.log('Reference data is up to date.'); }
  else if (command === 'seed-sample') { if (config.production) throw new Error('Sample data is invented and must not be loaded in production.'); await seedSample(db); console.log('Sample gyms and plans added.'); }
  else if (command === 'create-admin') {
    // The person registers in the normal way first, so no password passes through here.
    const user = argument && await db.one(`select id from users where email = lower($1) and status = 'active'`, [argument]);
    if (!user) throw new Error('Usage: npm run create-admin -- person@example.com  (they must have registered already)');
    await db.tx(async t => { await t.run(`insert into user_roles (user_id, role) values ($1, 'admin') on conflict do nothing`, [user.id]); await audit(t, null, 'user.roles', 'user', user.id, { after: ['admin'], by: 'command line' }); });
    console.log('Done. They are now an admin.');
  } else if (command === 'jobs') console.log(await runJobs({ db, config, now: () => new Date(), payments: new Map() }));
  else throw new Error('Commands: migrate, seed-reference, seed-sample, create-admin, jobs');
} catch (error) { console.error((error as Error).message); process.exitCode = 1; } finally { await db.close(); }
