import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { ROOT } from '../helpers/model';

const PORTS_DIR = path.join(ROOT, 'srv', 'ports');
const SRV_DIR = path.join(ROOT, 'srv');

/** Parses one file of srv/ports. */
function parsePortFile(file: string): ts.SourceFile {
  const fullPath = path.join(PORTS_DIR, file);
  return ts.createSourceFile(fullPath, fs.readFileSync(fullPath, 'utf8'), ts.ScriptTarget.ES2022, true);
}

/** Port files in srv/ports (all .ts files). */
function portFiles(): string[] {
  return fs
    .readdirSync(PORTS_DIR)
    .filter((file) => file.endsWith('.ts'))
    .sort();
}

/** Top-level statements that are not pure type declarations. */
function runtimeStatements(source: ts.SourceFile): string[] {
  return source.statements
    .filter((statement) => {
      if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
        return false;
      }
      if (ts.isImportDeclaration(statement)) {
        return statement.importClause?.isTypeOnly !== true;
      }
      if (ts.isExportDeclaration(statement)) {
        return !statement.isTypeOnly;
      }
      return true;
    })
    .map((statement) => ts.SyntaxKind[statement.kind]);
}

/** Every node anywhere in the file that carries runtime code. */
function runtimeNodes(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isClassDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isVariableStatement(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isBlock(node)
    ) {
      found.push(ts.SyntaxKind[node.kind]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Exported interfaces of all port files by name. */
function exportedInterfaces(): Map<string, ts.InterfaceDeclaration> {
  const interfaces = new Map<string, ts.InterfaceDeclaration>();
  for (const file of portFiles()) {
    for (const statement of parsePortFile(file).statements) {
      const exported = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      if (ts.isInterfaceDeclaration(statement) && exported) {
        interfaces.set(statement.name.text, statement);
      }
    }
  }
  return interfaces;
}

/** Operations of an interface with their parameter names; '?' marks an optional parameter. */
function operations(declaration: ts.InterfaceDeclaration | undefined): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const member of declaration?.members ?? []) {
    if (!member.name || !ts.isIdentifier(member.name)) {
      continue;
    }
    let parameters: readonly ts.ParameterDeclaration[] = [];
    if (ts.isMethodSignature(member)) {
      parameters = member.parameters;
    } else if (ts.isPropertySignature(member) && member.type && ts.isFunctionTypeNode(member.type)) {
      parameters = member.type.parameters;
    }
    result[member.name.text] = parameters.map((p) => `${p.name.getText()}${p.questionToken ? '?' : ''}`);
  }
  return result;
}

/** All .ts files under a folder, recursively. */
function tsFilesUnder(folder: string): string[] {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      return tsFilesUnder(full);
    }
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

describe('port contracts (srv/ports)', () => {
  it('holds exactly the port files of F-03 and F-05: agent, bank, closing-task, ledger, model and posting (F-03 AC-3, F-05 AC-10)', () => {
    expect(portFiles()).toEqual([
      'agent.port.ts',
      'bank.port.ts',
      'closing-task.port.ts',
      'ledger.port.ts',
      'model.port.ts',
      'posting.port.ts',
    ]);
  });

  it('contains only type declarations and type-only imports (F-03 AC-3, SRV-10)', () => {
    const offenders = portFiles().flatMap((file) => runtimeStatements(parsePortFile(file)).map((kind) => `${file}: ${kind}`));
    expect(offenders).toEqual([]);
  });

  it('contains no class, function, variable, enum or method body (F-03 AC-3, SRV-10)', () => {
    const offenders = portFiles().flatMap((file) => runtimeNodes(parsePortFile(file)).map((kind) => `${file}: ${kind}`));
    expect(offenders).toEqual([]);
  });

  it('exports ClosingTaskPort with listClosingTasks(companyCode, fiscalPeriod) (F-03 AC-3)', () => {
    expect(operations(exportedInterfaces().get('ClosingTaskPort'))).toEqual({
      listClosingTasks: ['companyCode', 'fiscalPeriod'],
    });
  });

  it('exports LedgerPort with exactly the six read and post operations of the scope table (F-03 AC-3)', () => {
    expect(operations(exportedInterfaces().get('LedgerPort'))).toEqual({
      listUninvoicedReceipts: ['companyCode', 'fiscalPeriod', 'since?'],
      listAccrualHistory: ['companyCode', 'supplier', 'beforePeriod', 'months'],
      listIntercompanyItems: ['companyCode', 'partnerCompanyCode', 'fiscalPeriod'],
      listOpenItems: ['companyCode', 'accountType', 'filter'],
      postJournalEntry: ['entry'],
      clearOpenItem: ['request'],
    });
  });

  it('exports BankPort with listBankLines(companyCode, since?) (F-03 AC-3)', () => {
    expect(operations(exportedInterfaces().get('BankPort'))).toEqual({
      listBankLines: ['companyCode', 'since?'],
    });
  });

  it('declares ModelPort only in srv/ports/model.port.ts (F-03 AC-3, F-05 AC-10)', () => {
    const declaring = tsFilesUnder(SRV_DIR).filter((file) => /\b(interface|type|class)\s+ModelPort\b/.test(fs.readFileSync(file, 'utf8')));
    expect(declaring.map((file) => path.relative(SRV_DIR, file).split(path.sep).join('/'))).toEqual(['ports/model.port.ts']);
  });
});
