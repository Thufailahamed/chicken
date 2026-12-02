export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`, 404);
export const forbidden = (perm: string) => new AppError('FORBIDDEN', `Missing permission: ${perm}`, 403);
export const rule = (code: string, message: string, details?: unknown) => new AppError(code, message, 409, details);
export const invalid = (message: string, details?: unknown) => new AppError('VALIDATION_FAILED', message, 422, details);

/** Codes raised by database triggers (RAISE(ABORT, 'CODE')). */
const DB_RULES: Record<string, string> = {
  NEGATIVE_BIRD_STOCK: 'Not enough birds in that batch/cage',
  NEGATIVE_INVENTORY: 'Not enough stock',
  CAGE_CAPACITY_EXCEEDED: 'Cage capacity would be exceeded',
  CAGE_INACTIVE: 'Cage is inactive',
  CAGE_UNDER_MAINTENANCE: 'Cage is under maintenance',
  CAGE_MIXING_NOT_ALLOWED: 'This cage does not allow mixed batches',
  CAGE_NOT_EMPTY: 'Cage still holds birds',
  CAPACITY_BELOW_OCCUPANCY: 'Capacity cannot be below current occupancy',
  BATCH_NOT_ACTIVE: 'Batch is not active',
  JOURNAL_UNBALANCED: 'Journal entry is not balanced',
  JOURNAL_ENTRY_NOT_DRAFT: 'Journal entry already posted',
  POSTED_RECORD_IMMUTABLE: 'Posted records cannot be changed; use a reversal',
  AUDIT_LOG_IMMUTABLE: 'Audit log is append-only',
  ALLOCATION_EXCEEDS_SETTLEMENT: 'Allocations exceed the payment amount',
  ALLOCATION_EXCEEDS_DOCUMENT: 'Allocation exceeds the outstanding balance of the document',
  ALLOCATION_DIRECTION_MISMATCH: 'Payment direction does not match the document',
  ALLOCATION_PARTY_MISMATCH: 'Payment party does not match the document',
  DOCUMENT_REVERSED: 'Document has been reversed',
};

export function mapDbError(e: unknown): AppError | null {
  const msg = e instanceof Error ? e.message : String(e);
  for (const code of Object.keys(DB_RULES)) {
    if (msg.includes(code)) return rule(code, DB_RULES[code]!);
  }
  if (/UNIQUE constraint failed: ([\w.]+(?:, [\w.]+)*)/.test(msg)) {
    const cols = /UNIQUE constraint failed: (.*?)(?::|$)/.exec(msg)?.[1] ?? '';
    return rule('DUPLICATE', `Duplicate value (${cols.trim()})`);
  }
  if (msg.includes('FOREIGN KEY constraint failed')) return rule('INVALID_REFERENCE', 'Referenced record does not exist');
  if (msg.includes('CHECK constraint failed')) return invalid(`Value rejected by database rule: ${msg.split('CHECK constraint failed:')[1]?.trim() ?? ''}`);
  return null;
}
