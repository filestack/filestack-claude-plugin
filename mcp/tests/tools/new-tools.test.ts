import nock from 'nock';
import { filestackAnalyze } from '../../src/tools/intelligence';
import { filestackZipFiles } from '../../src/tools/archive';
import { filestackScreenshotUrl } from '../../src/tools/capture';
import { filestackRunWorkflow } from '../../src/tools/workflow';
import { cleanEnv, decodePolicy, securityFromPath } from '../helpers/policy';
import {
  filestackVerifyWebhookSignature,
  filestackSignWebhookPayload,
} from '../../src/tools/webhook';

const TEST_KEY = 'testApiKey123';
const TEST_SECRET = 'test-app-secret';

describe('intelligence: filestackAnalyze', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: TEST_KEY, FILESTACK_APP_SECRET: TEST_SECRET };
    nock.cleanAll();
  });
  afterEach(() => {
    process.env = originalEnv;
    nock.cleanAll();
  });

  it('analyze auto-signs with the app secret', async () => {
    let path = '';
    nock('https://cdn.filestackcontent.com')
      .get(/\/security=policy:[^,]+,signature:[0-9a-f]{64}\/tags\/abc123XYZ$/)
      .reply(200, function (uri) { path = uri; return { tags: { auto: { cat: 99 } } }; });
    const r = await filestackAnalyze('tags', 'abc123XYZ');
    expect(r.error).toBeNull();
    const policy = decodePolicy(securityFromPath(path)!.policy);
    expect(policy.call).toEqual(['read', 'convert']);
    expect(policy.handle).toBe('abc123XYZ');
  });

  it('analyze without secret returns secret_required', async () => {
    delete process.env.FILESTACK_APP_SECRET;
    const r = await filestackAnalyze('sfw', 'abc123XYZ');
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe('secret_required');
  });

  it('doc_detection requests coords:true by default', async () => {
    nock('https://cdn.filestackcontent.com')
      .get(/\/security=policy:[^,]+,signature:[0-9a-f]{64}\/doc_detection=coords:true\/abc123XYZ$/)
      .reply(200, { coords: { x: 0, y: 10, width: 100, height: 50 } }, { 'Content-Type': 'application/json' });
    const r = await filestackAnalyze('doc_detection', 'abc123XYZ');
    expect(r.error).toBeNull();
    expect((r.result as { coords: unknown }).coords).toEqual({ x: 0, y: 10, width: 100, height: 50 });
  });

  it('non-JSON response returns a clear error', async () => {
    nock('https://cdn.filestackcontent.com')
      .get(/doc_detection=coords:false\/abc123XYZ$/)
      .reply(200, Buffer.from([0xff, 0xd8, 0xff]), { 'Content-Type': 'image/jpeg' });
    const r = await filestackAnalyze('doc_detection', 'abc123XYZ', { coords: false });
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe(415);
    expect(r.error?.message).toContain('coords:true');
    expect(r.error?.message).not.toMatch(/network error/i);
  });

  it('runs doc_detection with coords:true,preprocess:true params', async () => {
    nock('https://cdn.filestackcontent.com')
      .get(/\/security=policy:[^,]+,signature:[0-9a-f]{64}\/doc_detection=coords:true,preprocess:true\/abc123XYZ$/)
      .reply(200, { detected: true, corners: [[0, 0], [100, 0], [100, 100], [0, 100]] });
    const r = await filestackAnalyze('doc_detection', 'abc123XYZ', { coords: true, preprocess: true });
    expect(r.error).toBeNull();
  });

  it('runs text_sentiment with security path segment (REQUIRED per docs)', async () => {
    nock('https://cdn.filestackcontent.com')
      .get('/security=policy:P_B64,signature:SIG_HEX/text_sentiment=text:%22great%20product%22,language:en')
      .reply(200, { emotions: { Positive: 0.95 } });
    const r = await filestackAnalyze('text_sentiment', 'great product', {
      language: 'en',
      policy: 'P_B64',
      signature: 'SIG_HEX',
    });
    expect(r.error).toBeNull();
  });

  it('text_sentiment works with the secret (policy without handle)', async () => {
    let path = '';
    nock('https://cdn.filestackcontent.com')
      .get(/\/security=policy:[^,]+,signature:[0-9a-f]{64}\/text_sentiment=text:%22great%20product%22$/)
      .reply(200, function (uri) { path = uri; return { emotions: { Positive: 0.95 } }; });
    const r = await filestackAnalyze('text_sentiment', 'great product');
    expect(r.error).toBeNull();
    expect(decodePolicy(securityFromPath(path)!.policy).handle).toBeUndefined();
  });

  it('text_sentiment without secret returns secret_required', async () => {
    delete process.env.FILESTACK_APP_SECRET;
    const r = await filestackAnalyze('text_sentiment', 'great product', { language: 'en' });
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe('secret_required');
  });

  it('rejects unknown task', async () => {
    const r = await filestackAnalyze('bogus_task', 'abc');
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe('invalid_input');
  });
});

describe('archive: filestackZipFiles', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: TEST_KEY }; });
  afterEach(() => { process.env = originalEnv; });

  it('builds a zip URL from a list of handles', () => {
    const r = filestackZipFiles(['abc123', 'def456', 'ghi789']);
    expect(r.error).toBeNull();
    expect((r.result as { url: string }).url).toBe(
      `https://cdn.filestackcontent.com/${TEST_KEY}/zip/[abc123,def456,ghi789]`,
    );
  });

  it('rejects empty array', () => {
    const r = filestackZipFiles([]);
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe('invalid_input');
  });

  it('rejects more than 100 handles', () => {
    const handles = Array.from({ length: 101 }, (_, i) => `h${i}`);
    const r = filestackZipFiles(handles);
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe('invalid_input');
  });

  it('rejects malformed handle', () => {
    const r = filestackZipFiles(['abc123', 'has spaces and slashes/']);
    expect(r.result).toBeNull();
  });
});

describe('capture: filestackScreenshotUrl', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: TEST_KEY }; });
  afterEach(() => { process.env = originalEnv; });

  it('builds a screenshot URL with default params', () => {
    const r = filestackScreenshotUrl('https://example.com');
    expect(r.error).toBeNull();
    expect((r.result as { url: string }).url).toContain('urlscreenshot');
    expect((r.result as { url: string }).url).toContain(encodeURIComponent('https://example.com'));
  });

  it('emits explicit options as comma-separated params', () => {
    const r = filestackScreenshotUrl('https://example.com', { agent: 'mobile', mode: 'all', width: 1024, height: 768 });
    const url = (r.result as { url: string }).url;
    expect(url).toContain('urlscreenshot=agent:mobile,mode:all,width:1024,height:768');
  });

  it('rejects non-http targetUrl', () => {
    const r = filestackScreenshotUrl('not-a-url');
    expect(r.result).toBeNull();
  });
});

describe('workflow: filestackRunWorkflow', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: TEST_KEY };
    nock.cleanAll();
  });
  afterEach(() => { process.env = originalEnv; nock.cleanAll(); });

  it('run_workflow auto-signs with convert+runWorkflow', async () => {
    process.env.FILESTACK_APP_SECRET = TEST_SECRET;
    let path = '';
    nock('https://cdn.filestackcontent.com')
      .get(/\/security=policy:[^,]+,signature:[0-9a-f]{64}\/run_workflow=id:67d273c3-249c-4192-b228-9c3e1d003963\/abc123XYZ$/)
      .reply(200, function (uri) { path = uri; return { jobid: 'job-uuid', status: 'pending' }; });
    const r = await filestackRunWorkflow('abc123XYZ', '67d273c3-249c-4192-b228-9c3e1d003963');
    expect(r.error).toBeNull();
    const policy = decodePolicy(securityFromPath(path)!.policy);
    expect(policy.call).toEqual(['convert', 'runWorkflow']);
    expect(policy.handle).toBe('abc123XYZ');
  });

  it('run_workflow without secret returns secret_required', async () => {
    delete process.env.FILESTACK_APP_SECRET;
    const r = await filestackRunWorkflow('abc123XYZ', '67d273c3-249c-4192-b228-9c3e1d003963');
    expect(r.error?.code).toBe('secret_required');
  });

  it('runs a workflow with security policy chained in path', async () => {
    nock('https://cdn.filestackcontent.com')
      .get('/security=policy:P_B64,signature:SIG_HEX/run_workflow=id:67d273c3-249c-4192-b228-9c3e1d003963/abc123XYZ')
      .reply(200, { jobid: 'job-uuid' });
    const r = await filestackRunWorkflow(
      'abc123XYZ',
      '67d273c3-249c-4192-b228-9c3e1d003963',
      { policy: 'P_B64', signature: 'SIG_HEX' },
    );
    expect(r.error).toBeNull();
  });

  it('rejects malformed workflowId (not a UUID)', async () => {
    const r = await filestackRunWorkflow('abc123', 'not-a-uuid');
    expect(r.result).toBeNull();
    expect(r.error?.code).toBe('invalid_input');
  });
});

describe('webhook: signature verification', () => {
  // From a real Filestack sign formula: signature = HMAC-SHA256("{timestamp}.{body}", secret)
  const secret = 'webhook_secret_xyz';
  const body = '{"id":1,"action":"fp.upload"}';
  const timestamp = '1710000000';

  it('verifies a valid signature', () => {
    const signed = filestackSignWebhookPayload(body, secret, Number(timestamp));
    expect(signed.error).toBeNull();
    const signature = (signed.result as { 'FS-Signature': string })['FS-Signature'];

    const verified = filestackVerifyWebhookSignature(body, signature, timestamp, secret);
    expect(verified.error).toBeNull();
    expect((verified.result as { valid: boolean }).valid).toBe(true);
  });

  it('rejects an invalid signature with a constant-time compare', () => {
    const verified = filestackVerifyWebhookSignature(body, 'a'.repeat(64), timestamp, secret);
    expect(verified.error).toBeNull();
    expect((verified.result as { valid: boolean }).valid).toBe(false);
  });

  it('returns the expected signature alongside the verdict (for debugging)', () => {
    const verified = filestackVerifyWebhookSignature(body, 'wrong', timestamp, secret);
    const result = verified.result as { valid: boolean; expected: string };
    expect(result.valid).toBe(false);
    expect(result.expected).toMatch(/^[a-f0-9]{64}$/);
  });

  it('signature input is exactly "{timestamp}.{body}"', () => {
    const signed = filestackSignWebhookPayload(body, secret, Number(timestamp));
    const payload = (signed.result as { signPayload: string }).signPayload;
    expect(payload).toBe(`${timestamp}.${body}`);
  });

  it('rejects empty inputs', () => {
    expect(filestackVerifyWebhookSignature('', 'sig', 'ts', 'sec').result).toBeNull();
    expect(filestackVerifyWebhookSignature('body', '', 'ts', 'sec').result).toBeNull();
    expect(filestackVerifyWebhookSignature('body', 'sig', '', 'sec').result).toBeNull();
    expect(filestackVerifyWebhookSignature('body', 'sig', 'ts', '').result).toBeNull();
  });
});
