import nock from 'nock';
import { filestackConvertVideo, filestackVideoStatus } from '../../src/tools/video';
import { cleanEnv, decodePolicy, securityFromPath } from '../helpers/policy';

const CDN = 'https://cdn.filestackcontent.com';
const KEY = 'testApiKey123';
const HANDLE = 'abc123XYZ';
const UUID = '3f2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d';

describe('video tools', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: KEY }; nock.cleanAll(); });
  afterEach(() => { process.env = originalEnv; nock.cleanAll(); });

  it('convert_video status_url uses video_status on the source', async () => {
    nock(CDN).get(`/video_convert=preset:h264/${HANDLE}`).reply(200, { uuid: UUID, timestamp: 1 });
    const r = await filestackConvertVideo(HANDLE, 'h264');
    expect(r.error).toBeNull();
    expect(r.result?.status_url).toBe(`${CDN}/${KEY}/video_status=uuid:${UUID}/${HANDLE}`);
  });

  it('video_status polls video_status=uuid on the source', async () => {
    nock(CDN).get(`/${KEY}/video_status=uuid:${UUID}/${HANDLE}`).reply(200, { status: 'completed', data: { url: 'u' } });
    const r = await filestackVideoStatus(UUID, HANDLE);
    expect(r.error).toBeNull();
    expect((r.result as { status: string }).status).toBe('completed');
  });

  it('video_status signs with convert when the secret is set', async () => {
    process.env.FILESTACK_APP_SECRET = 'test-app-secret';
    let path = '';
    nock(CDN)
      .get(new RegExp(`^/${KEY}/security=policy:[^,]+,signature:[0-9a-f]{64}/video_status=uuid:${UUID}/${HANDLE}$`))
      .reply(200, function (uri) { path = uri; return { status: 'started' }; });
    const r = await filestackVideoStatus(UUID, HANDLE);
    expect(r.error).toBeNull();
    const policy = decodePolicy(securityFromPath(path)!.policy);
    expect(policy.call).toEqual(['convert']);
    expect(policy.handle).toBe(HANDLE);
  });

  it('video_status encodes a URL source', async () => {
    nock(CDN).get(`/${KEY}/video_status=uuid:${UUID}/https%3A%2F%2Fexample.com%2Fv.mp4`).reply(200, { status: 'pending' });
    const r = await filestackVideoStatus(UUID, 'https://example.com/v.mp4');
    expect(r.error).toBeNull();
  });

  it('video_status requires the source', async () => {
    const r = await filestackVideoStatus(UUID, '');
    expect(r.error?.code).toBe('invalid_input');
  });

  it('rejects unknown preset hls', async () => {
    const r = await filestackConvertVideo(HANDLE, 'hls');
    expect(r.error?.code).toBe('invalid_input');
    expect(r.error?.message).toContain('hls.variant');
  });

  it('rejects unknown option email', async () => {
    const r = await filestackConvertVideo(HANDLE, 'h264', { email: 'a@b.c' } as never);
    expect(r.error?.code).toBe('invalid_input');
    expect(r.error?.message).toContain('email');
  });

  it('accepts location/path options and quotes the path', async () => {
    nock(CDN).get(`/video_convert=preset:mp4,location:s3,path:%22/videos/%22/${HANDLE}`).reply(200, { uuid: UUID });
    const r = await filestackConvertVideo(HANDLE, 'mp4', { location: 's3', path: '/videos/' });
    expect(r.error).toBeNull();
  });
});
