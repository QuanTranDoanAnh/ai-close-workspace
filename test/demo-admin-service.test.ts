import path from 'node:path';
import cds from '@sap/cds';

const { GET } = cds.test(path.join(__dirname, '..'));
const alice = { auth: { username: 'alice', password: '' } };

describe('DemoAdminService', () => {
  it('serves the service root (F-01 AC-5)', async () => {
    const response = await GET('/odata/v4/demo-admin', alice);
    expect(response.status).toBe(200);
  });
});
