import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export interface Config {
  production: boolean; host: string; port: number; databaseUrl: string | null; localDbDir: string;
  jwtSecret: string; passSecret: string; corsOrigins: string[]; trustProxy: boolean;
  sandboxPayments: boolean; sandboxSecret: string; rateLimit: number; signInRateLimit: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const problems: string[] = [];
  const secret = (key: string) => {
    const value = env[key]?.trim();
    if (value && value.length >= 32) return value;
    if (production) problems.push(`${key} must be set and at least 32 characters`);
    else if (value) problems.push(`${key} is shorter than 32 characters`);
    return randomBytes(48).toString('base64url'); // development only: changes on every start
  };
  const config: Config = {
    production,
    host: env.HOST || '127.0.0.1',
    port: Number(env.PORT || 4000),
    databaseUrl: env.DATABASE_URL || null,
    // Outside the project on purpose: the project folder may be synced to the cloud, which corrupts live databases.
    localDbDir: env.LOCAL_DB_DIR || path.join(os.homedir(), '.fitverse', 'dev-db'),
    jwtSecret: secret('JWT_SECRET'),
    passSecret: secret('PASS_SECRET'),
    corsOrigins: (env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
    trustProxy: env.TRUST_PROXY === 'true',
    sandboxPayments: env.SANDBOX_PAYMENTS === 'true',
    sandboxSecret: env.SANDBOX_PAYMENTS_SECRET || randomBytes(48).toString('base64url'),
    rateLimit: 300,
    signInRateLimit: 10,
  };
  if (production && !config.databaseUrl) problems.push('DATABASE_URL must be set');
  if (production && config.sandboxPayments) problems.push('SANDBOX_PAYMENTS must be off');
  if (production && config.jwtSecret === config.passSecret) problems.push('JWT_SECRET and PASS_SECRET must differ');
  if (!Number.isInteger(config.port)) problems.push('PORT must be a number');
  if (problems.length) throw new Error(`Configuration problem:\n- ${problems.join('\n- ')}`);
  return config;
}
