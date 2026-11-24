import path from 'node:path';
import cds from '@sap/cds';

const { GET } = cds.test(path.join(__dirname, '..'));
const alice = { auth: { username: 'alice', password: '' } };

describe('WorkspaceService', () => {
  it('serves the index page (F-01 AC-5)', async () => {
    const response = await GET('/', alice);
    expect(response.status).toBe(200);
  });

  it('serves the service root (F-01 AC-5)', async () => {
    const response = await GET('/odata/v4/workspace', alice);
    expect(response.status).toBe(200);
  });

  it('runs on in-memory SQLite (F-01 AC-5)', () => {
    const db = cds.env.requires.db as { kind?: string; credentials?: { url?: string } };
    expect(db.kind).toBe('sqlite');
    expect(db.credentials?.url).toBe(':memory:');
  });
});
