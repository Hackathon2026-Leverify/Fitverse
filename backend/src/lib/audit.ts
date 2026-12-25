import type { Sql } from './db.ts';
export const audit = (sql: Sql, actorId: string | null, action: string, subjectType: string, subjectId: string, detail: object = {}) =>
  sql.run('insert into audit_logs (actor_id, action, subject_type, subject_id, detail) values ($1, $2, $3, $4, $5::jsonb)', [actorId, action, subjectType, subjectId, JSON.stringify(detail)]);
