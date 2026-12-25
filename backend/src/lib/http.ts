import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { ApiError, forbidden } from './errors.ts';
import type { PaymentProvider } from '../providers/payments.ts';

export interface Ctx { db: Db; config: Config; now(): Date; payments: Map<string, PaymentProvider> }
export interface Viewer { id: string; email: string; fullName: string; cityId: string | null; countryCode: string | null; tz: string; gender: string | null; roles: string[] }

type Shape = z.ZodType | undefined;
type Out<S extends Shape> = S extends z.ZodType ? z.output<S> : undefined;
interface Spec<P extends Shape, Q extends Shape, B extends Shape, A extends 'public' | 'user' | 'admin'> {
  summary: string; tag: string; auth: A; params?: P; query?: Q; body?: B; status?: number; signIn?: boolean;
  run(input: { params: Out<P>; query: Out<Q>; body: Out<B>; user: A extends 'public' ? undefined : Viewer; req: FastifyRequest }): Promise<unknown>;
}
interface Documented { method: string; path: string; spec: Spec<any, any, any, any> }

export async function loadViewer(ctx: Ctx, id: string): Promise<Viewer> {
  // Read on every request, so suspending somebody or removing a role works at once.
  const u = await ctx.db.one(`select u.id, u.email, u.full_name, u.city_id, c.country_code, coalesce(c.timezone, 'UTC') tz, u.gender, u.status,
    array(select role from user_roles r where r.user_id = u.id) roles from users u left join cities c on c.id = u.city_id where u.id = $1`, [id]);
  if (!u) throw new ApiError(401, 'signed_out', 'Please sign in.');
  if (u.status !== 'active') throw new ApiError(403, 'account_inactive', 'This account is not active.');
  return { id: u.id, email: u.email, fullName: u.full_name, cityId: u.city_id, countryCode: u.country_code, tz: u.tz, gender: u.gender, roles: u.roles };
}

export function router(app: FastifyInstance, ctx: Ctx, docs: Documented[]) {
  const parse = (schema: Shape, value: unknown, where: string) => {
    if (!schema) return undefined;
    const result = schema.safeParse(value ?? {});
    if (result.success) return result.data;
    throw new ApiError(400, 'invalid_request', 'Some values are missing or not valid.', result.error.issues.map(i => ({ field: [where, ...i.path].join('.'), problem: i.message })));
  };
  const add = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') => <A extends 'public' | 'user' | 'admin', P extends Shape = undefined, Q extends Shape = undefined, B extends Shape = undefined>(path: string, spec: Spec<P, Q, B, A>) => {
    docs.push({ method, path, spec });
    app.route({
      method, url: path,
      config: spec.signIn ? { rateLimit: { max: ctx.config.signInRateLimit, timeWindow: '1 minute' } } : {},
      handler: async (req, reply) => {
        let user: Viewer | undefined;
        if (spec.auth !== 'public') {
          const claims = await req.jwtVerify<{ sub: string }>().catch(() => { throw new ApiError(401, 'signed_out', 'Please sign in.'); });
          user = await loadViewer(ctx, claims.sub);
          if (spec.auth === 'admin' && !user.roles.includes('admin')) throw forbidden();
        }
        const input = { params: parse(spec.params, req.params, 'path'), query: parse(spec.query, req.query, 'query'), body: parse(spec.body, req.body, 'body'), user, req };
        const result = await spec.run(input as any);
        reply.code(spec.status ?? (result === undefined ? 204 : 200));
        return result;
      },
    });
  };
  return { get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), del: add('DELETE') };
}
export type Router = ReturnType<typeof router>;

export function openApi(docs: Documented[]) {
  const json = (s: z.ZodType) => { const { $schema, ...rest } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as any; return rest; };
  const fields = (s: z.ZodType | undefined, where: string) => {
    if (!s) return [];
    const j = json(s);
    return Object.entries(j.properties ?? {}).map(([name, schema]) => ({ name, in: where, required: where === 'path' || (j.required ?? []).includes(name), schema }));
  };
  const paths: Record<string, any> = {};
  for (const { method, path, spec } of docs) {
    (paths[path.replace(/:(\w+)/g, '{$1}')] ??= {})[method.toLowerCase()] = {
      summary: spec.summary, tags: [spec.tag], ...(spec.auth === 'public' ? { security: [] } : {}), ...(spec.auth === 'admin' ? { description: 'Admins only.' } : {}),
      parameters: [...fields(spec.params, 'path'), ...fields(spec.query, 'query')],
      ...(spec.body ? { requestBody: { required: true, content: { 'application/json': { schema: json(spec.body) } } } } : {}),
      responses: { [spec.status ?? 200]: { description: 'Success' }, default: { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
    };
  }
  return {
    openapi: '3.1.0', info: { title: 'FITVERSE API', version: '0.1.0' }, security: [{ bearer: [] }], paths,
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Error: { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, detail: {} } } } } },
    },
  };
}

// Shared pieces of request schemas.
export const uuid = z.uuid();
export const idParam = z.object({ id: uuid });
export const page = { limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).max(10000).default(0) };
export const list = z.string().max(300).transform(s => s.split(',').map(x => x.trim()).filter(Boolean));
export const flag = z.enum(['true', 'false']).transform(v => v === 'true');
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const minor = z.int().min(0).max(1e12);
export const day = z.iso.date();
export const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
