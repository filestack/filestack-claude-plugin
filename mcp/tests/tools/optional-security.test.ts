import nock from 'nock';
import { filestackRetrieve, filestackDelete } from '../../src/tools/files';
import { filestackAnalyze } from '../../src/tools/intelligence';
import { filestackRunWorkflow } from '../../src/tools/workflow';
import { filestackTransformUrl, filestackTransformApply } from '../../src/tools/transform';
import { filestackConvertDocument } from '../../src/tools/document';
import { filestackZipFiles } from '../../src/tools/archive';
import { filestackScreenshotUrl } from '../../src/tools/capture';
import { cleanEnv, decodePolicy, securityFromPath } from '../helpers/policy';

const KEY = 'testApiKey123';
const SECRET = 'test-app-secret';
const HANDLE = 'abc123XYZ';

describe('optional security on API tools', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: KEY }; nock.cleanAll(); });
  afterEach(() => { process.env = originalEnv; nock.cleanAll(); });

  it('retrieve tries unsigned first even when the secret is set', async () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    nock('https://www.filestackapi.com')
      .get(`/api/file/${HANDLE}/metadata`)
      .query({ key: KEY })
      .reply(200, { filename: 'a.jpg' });
    const r = await filestackRetrieve(HANDLE);
    expect(r.error).toBeNull();
  });

  it('retrieve retries signed with read+stat when security is required', async () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    let query: Record<string, string> = {};
    nock('https://www.filestackapi.com')
      .get(`/api/file/${HANDLE}/metadata`)
      .query({ key: KEY })
      .reply(400, 'This action has been secured by the developer of this app. Proper credentials not provided');
    nock('https://www.filestackapi.com')
      .get(`/api/file/${HANDLE}/metadata`)
      .query((q) => { query = q as Record<string, string>; return Boolean(q.policy); })
      .reply(200, { filename: 'a.jpg' });
    const r = await filestackRetrieve(HANDLE);
    expect(r.error).toBeNull();
    const policy = decodePolicy(query.policy);
    expect(policy.call).toEqual(['read', 'stat']);
    expect(policy.handle).toBe(HANDLE);
  });

  it('explains a signature mismatch with the configured secret', async () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    nock('https://www.filestackapi.com')
      .delete(`/api/file/${HANDLE}`)
      .query(true)
      .reply(403, 'The signature was not valid.');
    const r = await filestackDelete(HANDLE);
    expect(r.error?.code).toBe(403);
    expect(r.error?.message).toMatch(/app secret configured for the plugin may not match/i);
  });

  it('retrieve unsigned when no secret', async () => {
    nock('https://www.filestackapi.com')
      .get(`/api/file/${HANDLE}/metadata`)
      .query({ key: KEY })
      .reply(200, { filename: 'a.jpg' });
    const r = await filestackRetrieve(HANDLE);
    expect(r.error).toBeNull();
  });

  it('retrieve passes an explicit policy', async () => {
    nock('https://www.filestackapi.com')
      .get(`/api/file/${HANDLE}/metadata`)
      .query({ key: KEY, policy: 'P', signature: 'S' })
      .reply(200, { filename: 'a.jpg' });
    const r = await filestackRetrieve(HANDLE, { policy: 'P', signature: 'S' });
    expect(r.error).toBeNull();
  });

  it('transform_apply adds the security segment first', async () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    let path = '';
    nock('https://process.filestackapi.com')
      .get(/^\/testApiKey123\/security=policy:[^,]+,signature:[0-9a-f]{64}\/resize=width:100\/store\/abc123XYZ$/)
      .reply(200, function (uri) { path = uri; return { handle: 'new', url: 'https://cdn.filestackcontent.com/new' }; });
    const r = await filestackTransformApply(HANDLE, [{ operation: 'resize', params: { width: 100 } }]);
    expect(r.error).toBeNull();
    expect(decodePolicy(securityFromPath(path)!.policy).call).toEqual(['convert', 'store']);
  });
});

describe('URL tools do not sign unless signed:true', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: KEY, FILESTACK_APP_SECRET: SECRET }; });
  afterEach(() => { process.env = originalEnv; });

  const urlOf = (r: { result: unknown }) =>
    typeof r.result === 'string' ? r.result : (r.result as { url: string }).url;

  it('transform_url', () => {
    expect(urlOf(filestackTransformUrl(HANDLE, [{ operation: 'resize', params: { width: 100 } }]))).not.toContain('security=');
    const signed = urlOf(filestackTransformUrl(HANDLE, [{ operation: 'resize', params: { width: 100 } }], { signed: true }));
    expect(signed).toMatch(/^https:\/\/cdn\.filestackcontent\.com\/security=policy:[^,]+,signature:[0-9a-f]{64}\/resize=width:100\/abc123XYZ$/);
    const policy = decodePolicy(securityFromPath(signed)!.policy);
    expect(policy.call).toEqual(['read', 'convert']);
    expect(policy.handle).toBe(HANDLE);
  });

  it('convert_document', () => {
    expect(urlOf(filestackConvertDocument(HANDLE, 'pdf'))).not.toContain('security=');
    expect(urlOf(filestackConvertDocument(HANDLE, 'pdf', undefined, { signed: true })))
      .toMatch(/^https:\/\/cdn\.filestackcontent\.com\/security=policy:[^,]+,signature:[0-9a-f]{64}\/output=format:pdf\/abc123XYZ$/);
  });

  it('zip_files', () => {
    expect(urlOf(filestackZipFiles([HANDLE]))).not.toContain('security=');
    expect(urlOf(filestackZipFiles([HANDLE], { signed: true })))
      .toMatch(/^https:\/\/cdn\.filestackcontent\.com\/testApiKey123\/security=policy:[^,]+,signature:[0-9a-f]{64}\/zip\/\[abc123XYZ\]$/);
  });

  it('screenshot_url', () => {
    expect(urlOf(filestackScreenshotUrl('https://example.com'))).not.toContain('security=');
    expect(urlOf(filestackScreenshotUrl('https://example.com', undefined, { signed: true })))
      .toMatch(/^https:\/\/cdn\.filestackcontent\.com\/testApiKey123\/security=policy:[^,]+,signature:[0-9a-f]{64}\/urlscreenshot\/https%3A%2F%2Fexample\.com$/);
  });

  it('screenshot signed policy is scoped to the target URL', () => {
    const r = filestackScreenshotUrl('https://example.com/a?b=1', undefined, { signed: true });
    const policy = decodePolicy(securityFromPath(urlOf(r))!.policy);
    expect(policy.url).toBe('^https://example\\.com/a\\?b=1$');
  });

  it('convert_document signed policy for an external URL is scoped to it', () => {
    const r = filestackConvertDocument('https://example.com/doc.docx', 'pdf', undefined, { signed: true });
    expect(decodePolicy(securityFromPath(urlOf(r))!.policy).url).toBe('^https://example\\.com/doc\\.docx$');
  });

  it('explicit policy/signature are used as given', () => {
    expect(urlOf(filestackTransformUrl(HANDLE, [{ operation: 'flip' }], { policy: 'P', signature: 'S' })))
      .toBe('https://cdn.filestackcontent.com/security=policy:P,signature:S/flip/abc123XYZ');
  });

  it('signed:true without secret returns secret_required', () => {
    delete process.env.FILESTACK_APP_SECRET;
    const r = filestackTransformUrl(HANDLE, [{ operation: 'flip' }], { signed: true });
    expect(r.error?.code).toBe('secret_required');
  });
});

describe('explicit top-level policy on always-secured tools', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: KEY }; nock.cleanAll(); });
  afterEach(() => { process.env = originalEnv; nock.cleanAll(); });

  it('analyze uses a top-level policy/signature', async () => {
    nock('https://cdn.filestackcontent.com').get('/security=policy:P,signature:S/sfw/abc123XYZ').reply(200, { sfw: true });
    const r = await filestackAnalyze('sfw', HANDLE, undefined, { policy: 'P', signature: 'S' });
    expect(r.error).toBeNull();
  });

  it('run_workflow uses a top-level policy/signature', async () => {
    nock('https://cdn.filestackcontent.com')
      .get('/security=policy:P,signature:S/run_workflow=id:67d273c3-249c-4192-b228-9c3e1d003963/abc123XYZ')
      .reply(200, { jobid: 'j' });
    const r = await filestackRunWorkflow(HANDLE, '67d273c3-249c-4192-b228-9c3e1d003963', undefined, { policy: 'P', signature: 'S' });
    expect(r.error).toBeNull();
  });
});
