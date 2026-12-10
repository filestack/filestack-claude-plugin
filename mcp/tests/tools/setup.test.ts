import nock from 'nock';
import { filestackCheckSetup } from '../../src/tools/setup';

const KEY = 'AKsetupTest123';
const PREFETCH = 'https://upload.filestackapi.com';

describe('filestack_check_setup', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, FILESTACK_API_KEY: KEY };
    delete process.env.FILESTACK_APP_SECRET;
    delete process.env.FILESTACK_USER_CONFIG_API_KEY;
    delete process.env.FILESTACK_USER_CONFIG_APP_SECRET;
    nock.cleanAll();
  });

  afterEach(() => {
    process.env = originalEnv;
    nock.cleanAll();
  });

  it('reports a valid key', async () => {
    nock(PREFETCH).post('/prefetch', { apikey: KEY }).reply(200, { permissions: {}, settings: {} });
    const res = await filestackCheckSetup();
    expect(res.result).toMatchObject({ apiKeySet: true, appSecretSet: false, keyValid: true, blocked: false });
  });

  it('returns the (public) API key so Claude can write it into the app .env', async () => {
    nock(PREFETCH).post('/prefetch').reply(200, {});
    const res = await filestackCheckSetup();
    expect(res.result?.apiKey).toBe(KEY);
  });

  it('says a configured secret is not verified', async () => {
    process.env.FILESTACK_APP_SECRET = 'sekret';
    nock(PREFETCH).post('/prefetch').reply(200, {});
    const res = await filestackCheckSetup();
    expect(res.result?.message).toMatch(/not verified/i);
  });

  it('reports an unknown key', async () => {
    nock(PREFETCH).post('/prefetch').reply(404, { error: 'application not found' });
    const res = await filestackCheckSetup();
    expect(res.result).toMatchObject({ keyValid: false, blocked: false });
    expect(res.result?.message).toMatch(/not found/i);
  });

  it('reports a blocked app', async () => {
    nock(PREFETCH).post('/prefetch').reply(429, { blocked: true });
    const res = await filestackCheckSetup();
    expect(res.result).toMatchObject({ keyValid: true, blocked: true });
    expect(res.result?.message).toContain('dev.filestack.com');
  });

  it('reports the app secret when set', async () => {
    process.env.FILESTACK_APP_SECRET = 'sekret';
    nock(PREFETCH).post('/prefetch').reply(200, {});
    const res = await filestackCheckSetup();
    expect(res.result?.appSecretSet).toBe(true);
  });

  it('explains onboarding when no key is configured, without calling the API', async () => {
    delete process.env.FILESTACK_API_KEY;
    const res = await filestackCheckSetup();
    expect(res.result).toMatchObject({ apiKeySet: false, keyValid: null });
    expect(res.result?.message).toContain('https://dev.filestack.com/signup/free/');
    expect(res.result?.message).toContain('/plugin configure');
    expect(nock.pendingMocks()).toHaveLength(0);
  });
});
