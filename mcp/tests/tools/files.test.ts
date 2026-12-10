import nock from 'nock';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { cleanEnv, decodePolicy } from '../helpers/policy';
import { init } from 'filestack-js';
import { filestackRetrieve, filestackDelete, filestackStoreUrl, filestackUpload } from '../../src/tools/files';

jest.mock('filestack-js', () => ({ init: jest.fn() }));

const mockInit = init as jest.MockedFunction<typeof init>;

const TEST_KEY = 'testApiKey123';
const TEST_HANDLE = 'abc123XYZ';

describe('file tools', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: TEST_KEY };
    nock.cleanAll();
  });

  afterEach(() => {
    process.env = originalEnv;
    nock.cleanAll();
  });

  describe('filestackRetrieve', () => {
    it('returns file metadata on success', async () => {
      const metadata = { filename: 'test.jpg', size: 1024, type: 'image/jpeg' };
      nock('https://www.filestackapi.com')
        .get(`/api/file/${TEST_HANDLE}/metadata`)
        .query({ key: TEST_KEY })
        .reply(200, metadata);

      const result = await filestackRetrieve(TEST_HANDLE);
      expect(result.error).toBeNull();
      expect(result.result).toMatchObject(metadata);
    });

    it('returns onboarding error when no key is configured', async () => {
      delete process.env.FILESTACK_API_KEY;
      const result = await filestackRetrieve(TEST_HANDLE);
      expect(result.error?.code).toBe('auth_required');
      expect(result.error?.message).toContain('https://dev.filestack.com/signup/free/');
    });

    it('returns error on 404', async () => {
      nock('https://www.filestackapi.com')
        .get(`/api/file/${TEST_HANDLE}/metadata`)
        .query({ key: TEST_KEY })
        .reply(404, 'Not Found');

      const result = await filestackRetrieve(TEST_HANDLE);
      expect(result.result).toBeNull();
      expect(result.error?.code).toBe(404);
    });

    it('returns error on 401', async () => {
      nock('https://www.filestackapi.com')
        .get(`/api/file/${TEST_HANDLE}/metadata`)
        .query({ key: TEST_KEY })
        .reply(401, 'Unauthorized');

      const result = await filestackRetrieve(TEST_HANDLE);
      expect(result.result).toBeNull();
      expect(result.error?.code).toBe(401);
    });
  });

  describe('filestackDelete', () => {
    it('delete auto-signs with remove', async () => {
      process.env.FILESTACK_APP_SECRET = 'test-app-secret';
      let query: Record<string, string> = {};
      nock('https://www.filestackapi.com')
        .delete(`/api/file/${TEST_HANDLE}`)
        .query((q) => { query = q as Record<string, string>; return true; })
        .reply(200, '');

      const result = await filestackDelete(TEST_HANDLE);
      expect(result.error).toBeNull();
      expect((result.result as { status: string })?.status).toBe('ok');
      expect(query.key).toBe(TEST_KEY);
      const policy = decodePolicy(query.policy);
      expect(policy.call).toEqual(['remove']);
      expect(policy.handle).toBe(TEST_HANDLE);
      expect(query.signature).toMatch(/^[0-9a-f]{64}$/);
    });

    it('delete without secret returns secret_required', async () => {
      const result = await filestackDelete(TEST_HANDLE);
      expect(result.error?.code).toBe('secret_required');
    });

    it('appends policy and signature when provided', async () => {
      nock('https://www.filestackapi.com')
        .delete(`/api/file/${TEST_HANDLE}`)
        .query({ key: TEST_KEY, policy: 'mypolicy', signature: 'mysig' })
        .reply(200, '');

      const result = await filestackDelete(TEST_HANDLE, 'mypolicy', 'mysig');
      expect(result.error).toBeNull();
    });

    it('returns error on 403', async () => {
      nock('https://www.filestackapi.com')
        .delete(`/api/file/${TEST_HANDLE}`)
        .query({ key: TEST_KEY, policy: 'mypolicy', signature: 'mysig' })
        .reply(403, 'Policy required');

      const result = await filestackDelete(TEST_HANDLE, 'mypolicy', 'mysig');
      expect(result.result).toBeNull();
      expect(result.error?.code).toBe(403);
    });
  });

  describe('filestackStoreUrl', () => {
    const SDK_RESPONSE = {
      handle: 'h1', url: 'https://cdn.filestackcontent.com/h1', filename: 'a.jpg',
      size: 10, type: 'image/jpeg', mimetype: 'image/jpeg', container: 'bucket', key: 'k',
    };

    beforeEach(() => { mockInit.mockReset(); });

    function sdkWith(storeURL: jest.Mock) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockInit.mockReturnValue({ storeURL, on: jest.fn() } as any);
    }

    it('stores a URL through client.storeURL and returns the handle', async () => {
      const storeURL = jest.fn().mockResolvedValue(SDK_RESPONSE);
      sdkWith(storeURL);

      const result = await filestackStoreUrl('https://example.com/a.jpg', { path: '/x/', location: 's3' });

      expect(mockInit).toHaveBeenCalledWith(TEST_KEY);
      expect(storeURL).toHaveBeenCalledWith('https://example.com/a.jpg', { path: '/x/', location: 's3' }, undefined, undefined);
      expect(result).toEqual({
        result: { handle: 'h1', url: 'https://cdn.filestackcontent.com/h1', filename: 'a.jpg', size: 10, type: 'image/jpeg' },
        error: null,
      });
    });

    it('drops unknown store options', async () => {
      const storeURL = jest.fn().mockResolvedValue(SDK_RESPONSE);
      sdkWith(storeURL);
      await filestackStoreUrl('https://example.com/a.jpg', { path: '/x/', foo: 1 });
      expect(storeURL.mock.calls[0][1]).toEqual({ path: '/x/' });
    });

    it('passes security when the secret is set', async () => {
      process.env.FILESTACK_APP_SECRET = 'test-app-secret';
      const storeURL = jest.fn().mockResolvedValue(SDK_RESPONSE);
      sdkWith(storeURL);
      await filestackStoreUrl('https://example.com/a.jpg');
      const security = storeURL.mock.calls[0][3] as { policy: string; signature: string };
      expect(decodePolicy(security.policy).call).toEqual(['store', 'convert']);
      expect(security.signature).toMatch(/^[0-9a-f]{64}$/);
    });

    it('maps SDK HTTP errors to the API status and reason', async () => {
      sdkWith(jest.fn().mockRejectedValue({ message: 'Request failed', response: { status: 403, data: { error: 'Application blocked' } } }));
      const result = await filestackStoreUrl('https://example.com/a.jpg');
      expect(result).toEqual({ result: null, error: { code: 403, message: 'Store failed: Application blocked' } });
    });

    it('maps other SDK errors to a 500 with the message', async () => {
      sdkWith(jest.fn().mockRejectedValue(new Error('Invalid store response {}')));
      const result = await filestackStoreUrl('https://example.com/a.jpg');
      expect(result).toEqual({ result: null, error: { code: 500, message: 'Invalid store response {}' } });
    });

    it('upload with a URL goes through storeURL', async () => {
      const storeURL = jest.fn().mockResolvedValue(SDK_RESPONSE);
      sdkWith(storeURL);
      const result = await filestackUpload('https://example.com/a.jpg');
      expect(storeURL).toHaveBeenCalled();
      expect(result.result?.handle).toBe('h1');
    });

    it('returns onboarding error when no key is configured', async () => {
      delete process.env.FILESTACK_API_KEY;
      const result = await filestackStoreUrl('https://example.com/image.jpg');
      expect(result.error?.code).toBe('auth_required');
    });
  });

  describe('filestackUpload (local path)', () => {
    let tmpDir: string;
    let localFile: string;

    beforeEach(async () => {
      mockInit.mockReset();
      tmpDir = await mkdtemp(join(tmpdir(), 'fs-upload-'));
      localFile = join(tmpDir, 'a.txt');
      await writeFile(localFile, 'hello');
    });

    afterEach(async () => {
      await rm(tmpDir, { recursive: true, force: true });
    });

    // Mimics filestack-js: API failures are emitted on 'upload.error' and the
    // promise rejects with the file object ({ status: 'Failed' }), not an Error.
    function clientFailingWith(event?: unknown) {
      const handlers: Record<string, (e: unknown) => void> = {};
      const on = jest.fn((name: string, fn: (e: unknown) => void) => { handlers[name] = fn; });
      const upload = jest.fn(async () => {
        if (event) handlers['upload.error']?.(event);
        throw { status: 'Failed' };
      });
      return { on, upload };
    }

    it('uploads a local path through the SDK client', async () => {
      const upload = jest.fn().mockResolvedValue({
        handle: 'h1',
        url: 'https://cdn.filestackcontent.com/h1',
        filename: 'a.txt',
        size: 5,
        type: 'text/plain',
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockInit.mockReturnValue({ upload, on: jest.fn() } as any);

      const result = await filestackUpload(localFile, { path: '/x/' });

      expect(mockInit).toHaveBeenCalledWith(TEST_KEY);
      expect(upload).toHaveBeenCalledWith(localFile, {}, { path: '/x/' }, undefined, undefined);
      expect(result.result).toEqual({
        handle: 'h1',
        url: 'https://cdn.filestackcontent.com/h1',
        filename: 'a.txt',
        size: 5,
        type: 'text/plain',
      });
    });

    it('upload passes security to client.upload when the secret is set', async () => {
      process.env.FILESTACK_APP_SECRET = 'test-app-secret';
      const upload = jest.fn().mockResolvedValue({ handle: 'h1', url: 'u', filename: 'a.txt', size: 5, type: 'text/plain' });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockInit.mockReturnValue({ upload, on: jest.fn() } as any);

      await filestackUpload(localFile);

      const security = upload.mock.calls[0][4] as { policy: string; signature: string };
      expect(decodePolicy(security.policy).call).toEqual(['pick', 'store']);
      expect(security.signature).toMatch(/^[0-9a-f]{64}$/);
    });

    it('rejects a missing local path without calling the SDK', async () => {
      const missing = join(tmpDir, 'Makefile');

      const result = await filestackUpload(missing);

      expect(result.result).toBeNull();
      expect(result.error).toEqual({ code: 'invalid_input', message: expect.stringContaining(missing) });
      expect(mockInit).not.toHaveBeenCalled();
    });

    it('rejects a directory path without calling the SDK', async () => {
      const result = await filestackUpload(tmpDir);

      expect(result.error?.code).toBe('invalid_input');
      expect(mockInit).not.toHaveBeenCalled();
    });

    it('reports the API error the SDK emits on upload.error', async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockInit.mockReturnValue(clientFailingWith({
        message: 'FS-Cannot upload file. Start request failed',
        details: { code: 404, data: { error: 'application not found' } },
      }) as any);

      const result = await filestackUpload(localFile);

      expect(result).toEqual({ result: null, error: { code: 404, message: 'Upload failed: application not found' } });
    });

    it('returns a generic tool error when the SDK rejects without an error event', async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockInit.mockReturnValue(clientFailingWith() as any);

      const result = await filestackUpload(localFile);

      expect(result).toEqual({ result: null, error: { code: 500, message: 'Upload failed' } });
    });
  });
});
