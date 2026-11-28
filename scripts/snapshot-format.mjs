const types = new Set(['text', 'bigint', 'numeric', 'boolean', 'date', 'timestamptz', 'uuid']);
const keyTypes = new Set(['text', 'bigint', 'uuid']);
const identifier = value => typeof value === 'string' && /^[a-z][a-z0-9_]{0,62}$/.test(value);
export class InputError extends Error {}
function check(ok, message) { if (!ok) throw new InputError(message); }

export function validateSnapshot(input) {
  check(input?.version === 1, 'Expected snapshot version 1.');
  check(typeof input.name === 'string' && input.name.length > 0 && input.name.length <= 255 && !/[\x00-\x1f/\\]/.test(input.name), 'Invalid source name.');
  check(typeof input.snapshotAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(input.snapshotAt) && Number.isFinite(Date.parse(input.snapshotAt)) && new Date(input.snapshotAt).toISOString() === input.snapshotAt.replace('Z', '.000Z'), 'Expected a UTC snapshot timestamp (YYYY-MM-DDTHH:MM:SSZ).');
  check(Array.isArray(input.tables) && input.tables.length > 0 && input.tables.length <= 100, 'Expected 1–100 tables.');
  const names = new Set();
  for (const table of input.tables) {
    check(identifier(table?.name) && !names.has(table.name), 'Invalid or duplicate table name.');
    names.add(table.name);
    check(Array.isArray(table.columns) && table.columns.length > 0 && table.columns.length <= 128, 'Expected 1–128 columns.');
    const columns = new Set();
    for (const c of table.columns) {
      check(identifier(c?.name) && !columns.has(c.name) && types.has(c.type), 'Invalid column name or type.');
      columns.add(c.name);
    }
    check(table.columns.some(c => c.name === table.primaryKey && keyTypes.has(c.type)), 'Expected a single text, bigint or uuid primary key.');
    check(Array.isArray(table.rows), 'Expected rows.');
    for (const row of table.rows) {
      check(Array.isArray(row) && row.length === columns.size && row.every(v => v === null || typeof v === 'string'), 'Each cell must be a string or null; encode numbers as strings.');
    }
  }
  return input;
}
