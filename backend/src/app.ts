import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { Config } from './lib/config.ts';
import type { Db } from './lib/db.ts';
import { ApiError } from './lib/errors.ts';
import { openApi, router, type Ctx } from './lib/http.ts';
import { accountRoutes } from './modules/account.ts';
import { adminRoutes } from './modules/admin.ts';
import { gameRoutes } from './modules/game.ts';
import { gymRoutes } from './modules/gyms.ts';
import { nutritionRoutes } from './modules/nutrition.ts';
import { ownerRoutes } from './modules/owner.ts';
import { passportRoutes } from './modules/passport.ts';
import { profileRoutes } from './modules/profile.ts';
import { trainingRoutes } from './modules/training.ts';
import { SandboxPayments, type PaymentProvider } from './providers/payments.ts';

export interface AppOptions { db: Db; config: Config; now?: () => Date; payments?: PaymentProvider[]; logger?: FastifyServerOptions['logger'] }

export async function buildApp({ db, config, now = () => new Date(), payments = [], logger = false }: AppOptions) {
  const app = Fastify({ logger, trustProxy: config.trustProxy, bodyLimit: 256 * 1024 });
  const providers = [...payments, ...(config.sandboxPayments ? [new SandboxPayments(config.sandboxSecret)] : [])];
  const ctx: Ctx = { db, config, now, payments: new Map(providers.map(p => [p.id, p])) };

  await app.register(helmet);
  await app.register(cors, { origin: config.corsOrigins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(rateLimit, { max: config.rateLimit, timeWindow: '1 minute' });
  await app.register(jwt, { secret: config.jwtSecret, sign: { algorithm: 'HS256', expiresIn: '15m', iss: 'fitverse' }, verify: { algorithms: ['HS256'], allowedIss: 'fitverse' } });

  app.setErrorHandler((error: any, req, reply) => {
    if (error instanceof ApiError) return reply.code(error.status).send({ error: { code: error.code, message: error.message, ...(error.detail === undefined ? {} : { detail: error.detail }) } });
    if (error.statusCode === 429) return reply.code(429).send({ error: { code: 'too_many_requests', message: 'Too many requests. Wait a minute and try again.' } });
    if (error.statusCode >= 400 && error.statusCode < 500) return reply.code(error.statusCode).send({ error: { code: 'invalid_request', message: 'The request could not be read.' } });
    req.log.error(error);
    return reply.code(500).send({ error: { code: 'server_error', message: 'Something went wrong on our side.' } });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'There is nothing at this address.' } }));
  // Apps send an empty body with a JSON content type. Treat it as no body.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => { if (!body) return done(null, undefined); try { done(null, JSON.parse(body as string)); } catch { done(new ApiError(400, 'invalid_request', 'The request is not valid JSON.')); } });

  const docs: any[] = [], api = router(app, ctx, docs);
  app.get('/health', async () => { await db.one('select 1'); return { ok: true }; });
  accountRoutes(api, ctx, app); gymRoutes(api, ctx); passportRoutes(api, ctx, app); trainingRoutes(api, ctx); profileRoutes(api, ctx); nutritionRoutes(api, ctx); gameRoutes(api, ctx); ownerRoutes(api, ctx); adminRoutes(api, ctx);
  app.get('/openapi.json', async () => openApi(docs));
  await app.ready();
  return { app, ctx, docs };
}
