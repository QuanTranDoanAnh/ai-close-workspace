import fs from 'node:fs';

/** One bank statement line, with the element names of sim.BankLines. */
export interface StatementLine {
  ID: string;
  companyCode: string;
  houseBank: string;
  valueDate: string;
  businessPartner: string;
  payerName: string;
  reference: string;
  amount: string;
  currency: string;
  createdAt: string;
}

const CSV_FIELDS = [
  'ID',
  'companyCode',
  'houseBank',
  'valueDate',
  'businessPartner',
  'payerName',
  'reference',
  'amount',
  'currency',
] as const;

/** Splits one line of a ';' CSV file, honouring double quotes. */
function splitLine(line: string): string[] {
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
    } else if (!quoted && char === ';') {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

function stripByteOrderMark(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Loads the statement lines from the seed file of sim.BankLines; values stay the strings of the file. */
export function loadStatementLines(file: string, loadedAt: string): StatementLine[] {
  const content = stripByteOrderMark(fs.readFileSync(file, 'utf8'));
  const [headerLine = '', ...lines] = content.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = splitLine(headerLine).map((name) => name.trim());
  const missing = CSV_FIELDS.filter((field) => !header.includes(field));
  if (missing.length > 0) {
    throw new Error(`The statement line file lacks the columns ${missing.join(', ')}`);
  }
  return lines.map((line) => {
    const values = splitLine(line);
    const value = (field: string): string => values[header.indexOf(field)] ?? '';
    return {
      ID: value('ID'),
      companyCode: value('companyCode'),
      houseBank: value('houseBank'),
      valueDate: value('valueDate'),
      businessPartner: value('businessPartner'),
      payerName: value('payerName'),
      reference: value('reference'),
      amount: value('amount'),
      currency: value('currency'),
      createdAt: loadedAt,
    };
  });
}

/** The lines of a company code; with `since`, only those created after it. */
export function selectStatementLines(lines: StatementLine[], companyCode: string, since?: string): StatementLine[] {
  const after = since === undefined ? undefined : new Date(since).getTime();
  return lines.filter((line) => line.companyCode === companyCode && (after === undefined || new Date(line.createdAt).getTime() > after));
}
