/** An error the caller should see. Anything else becomes a plain 500 with no detail. */
export class ApiError extends Error {
  status: number; code: string; detail?: unknown;
  constructor(status: number, code: string, message: string, detail?: unknown) { super(message); this.status = status; this.code = code; this.detail = detail; }
}
export const notFound = (what: string) => new ApiError(404, 'not_found', `${what} was not found.`);
export const forbidden = (message = 'You do not have access to this.') => new ApiError(403, 'forbidden', message);
export const conflict = (code: string, message: string, detail?: unknown) => new ApiError(409, code, message, detail);
export const invalid = (code: string, message: string, detail?: unknown) => new ApiError(422, code, message, detail);
