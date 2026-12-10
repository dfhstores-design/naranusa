// Envelope balasan sama persis dengan GAS v13.6.2.
// ok:  { ok: true, ...data }
// err: { ok: false, error: { code, message } }

export type ApiOk = { ok: true } & Record<string, unknown>;
export type ApiErr = { ok: false; error: { code: string; message: string } };
export type ApiEnvelope = ApiOk | ApiErr;

export function ok(data: Record<string, unknown> = {}): ApiOk {
  return { ok: true, ...data };
}

export function err(code: string, message: string): ApiErr {
  return { ok: false, error: { code, message } };
}

export const E = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  BUSY: 'BUSY',
  BAD_REQUEST: 'BAD_REQUEST',
  INTERNAL: 'INTERNAL',
  PREMIUM_REQUIRED: 'PREMIUM_REQUIRED',
} as const;
