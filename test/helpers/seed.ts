import cds from '@sap/cds';

/** One row read from the database or a seed file. */
export type Row = Record<string, unknown>;

/** Reads all rows of an entity, optionally filtered, through the connected database. */
export async function readRows(entity: string, where?: Record<string, unknown>): Promise<Row[]> {
  const query = where ? cds.ql.SELECT.from(entity).where(where) : cds.ql.SELECT.from(entity);
  const result: unknown = await cds.run(query);
  return Array.isArray(result) ? (result as Row[]) : [];
}

/**
 * Converts a decimal amount to integer cents without floating-point arithmetic on strings.
 * Accepts the number or string form a database or OData response may return.
 */
export function cents(value: unknown): number {
  const text = typeof value === 'number' ? value.toFixed(2) : String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) {
    throw new Error(`Not a decimal amount: ${text}`);
  }
  const [, sign, whole, fraction] = match;
  const result = Number(whole) * 100 + Number((fraction ?? '').padEnd(2, '0'));
  return sign === '-' ? -result : result;
}

/** Converts 'MM/YYYY' into a sortable number YYYYMM. */
export function periodNumber(period: unknown): number {
  const match = /^(\d{2})\/(\d{4})$/.exec(String(period));
  if (!match) {
    throw new Error(`Not a period MM/YYYY: ${String(period)}`);
  }
  return Number(match[2]) * 100 + Number(match[1]);
}

/** Splits one CSV line with the given delimiter, honouring double quotes. */
function splitCsvLine(line: string, delimiter: string): string[] {
  const values: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === delimiter) {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

/** Parses a CSV seed file into its header and rows; the delimiter is ';' or ',' as in the header line. */
export function parseCsv(content: string): { header: string[]; rows: Row[] } {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const first = lines[0] ?? '';
  const delimiter = first.includes(';') ? ';' : ',';
  const header = splitCsvLine(first, delimiter).map((name) => name.trim());
  const rows = lines.slice(1).map((line) => {
    const values = splitCsvLine(line, delimiter);
    return Object.fromEntries(header.map((name, i) => [name, values[i] ?? '']));
  });
  return { header, rows };
}

/** Elements of an entity of the served model (cds.model, with generated foreign keys such as run_ID). */
export function servedElements(entity: string): Record<string, { type?: string; key?: boolean }> {
  const definition = cds.model?.definitions[entity] as unknown as
    { elements?: Record<string, { type?: string; key?: boolean }> } | undefined;
  return definition?.elements ?? {};
}
