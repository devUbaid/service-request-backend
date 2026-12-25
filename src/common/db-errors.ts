const UNIQUE_VIOLATION = '23505';

// Drizzle keeps the Postgres error code in `cause`.
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  while (typeof current === 'object' && current !== null) {
    const pg = current as { code?: string; constraint?: string; cause?: unknown };
    if (pg.code === UNIQUE_VIOLATION && pg.constraint === constraint) return true;
    current = pg.cause;
  }
  return false;
}

// What to log for an unexpected error. Drizzle puts the query values in the error
// message, and they can hold personal data, so log the query and the reason only.
export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { msg: String(error) };

  const { query, cause } = error as Error & {
    query?: string;
    cause?: { message?: string; code?: string };
  };
  // The stack starts with the message, keep only what comes after it.
  const stack = error.stack?.split(error.message).pop()?.trim();

  if (!query) return { msg: error.message, stack };
  return { msg: 'Database query failed', code: cause?.code, reason: cause?.message, query, stack };
}
