import nock from 'nock';
import { filestackTransformUrl, filestackTransformApply, formatParamValue } from '../../src/tools/transform';
import manifest from '../../src/tools/transforms-manifest.json';
import { cleanEnv } from '../helpers/policy';

const CDN = 'https://cdn.filestackcontent.com';

describe('transform URL formatting matches filestack-js', () => {
  it('formats values', () => {
    expect(formatParamValue([10, 20, 200, 200])).toBe('[10,20,200,200]');
    expect(formatParamValue([[1, 2], [3, 4]])).toBe('[[1,2],[3,4]]');
    expect(formatParamValue('/uploads/')).toBe('"/uploads/"');
    expect(formatParamValue('a,b')).toBe('"a,b"');
    expect(formatParamValue('top')).toBe('top');
    expect(formatParamValue(300)).toBe('300');
    expect(formatParamValue(true)).toBe('true');
  });

  it('crop dim array', () => {
    expect(filestackTransformUrl('H', [{ operation: 'crop', params: { dim: [10, 20, 200, 200] } }]).result)
      .toBe(`${CDN}/crop=dim:[10,20,200,200]/H`);
  });

  it('nested arrays and array positions', () => {
    expect(filestackTransformUrl('H', [
      { operation: 'partial_blur', params: { objects: [[10, 20, 200, 200], [300, 300, 50, 50]] } },
      { operation: 'watermark', params: { file: 'WM', position: ['top', 'right'] } },
    ]).result).toBe(`${CDN}/partial_blur=objects:[[10,20,200,200],[300,300,50,50]]/watermark=file:WM,position:[top,right]/H`);
  });

  it('scalar params unchanged', () => {
    expect(filestackTransformUrl('H', [{ operation: 'resize', params: { width: 300, fit: 'max' } }]).result)
      .toBe(`${CDN}/resize=width:300,fit:max/H`);
  });

  it('cache=false is emitted bare like the SDK', () => {
    expect(filestackTransformUrl('H', [{ operation: 'cache', params: { false: true } }]).result)
      .toBe(`${CDN}/cache=false/H`);
  });

  describe('store segment', () => {
    const originalEnv = process.env;
    beforeEach(() => { process.env = { ...cleanEnv(originalEnv), FILESTACK_API_KEY: 'KEY' }; nock.cleanAll(); });
    afterEach(() => { process.env = originalEnv; nock.cleanAll(); });

    it('quotes a store path', async () => {
      nock('https://process.filestackapi.com')
        .get('/KEY/resize=width:300/store=location:s3,path:%22/uploads/%22/H')
        .reply(200, { handle: 'N', url: `${CDN}/N` });
      const r = await filestackTransformApply('H', [{ operation: 'resize', params: { width: 300 } }], { location: 's3', path: '/uploads/' });
      expect(r.error).toBeNull();
    });
  });
});

describe('transforms manifest', () => {
  type Param = { name: string; values?: string[]; description?: string };
  const task = (name: string) => manifest.transforms.find((t) => t.name === name)!;
  const param = (t: string, p: string) => (task(t).params as Param[]).find((x) => x.name === p);

  it('manifest offers output strip', () => {
    expect(param('output', 'strip')).toBeDefined();
    expect(task('no_metadata').description).toMatch(/strip:true/);
  });

  it('manifest has no bare hls/dash preset', () => {
    const desc = param('video_convert', 'preset')!.description!;
    expect(desc).toContain('hls.variant');
    expect(desc).not.toMatch(/\b(hls|dash)\b(?!\.)/);
  });

  it('manifest resize align has no middle', () => {
    expect(param('resize', 'align')!.values).toEqual(['top', 'bottom', 'left', 'right', 'center', 'faces']);
  });

  it('oil_paint amount range 1-10', () => {
    expect(param('oil_paint', 'amount')!.description).toMatch(/1-10/);
  });

  it('cache params are false and expiry', () => {
    expect((task('cache').params as Param[]).map((p) => p.name).sort()).toEqual(['expiry', 'false']);
  });

  it('minify_js has no booleans param', () => {
    expect(param('minify_js', 'booleans')).toBeUndefined();
    expect(param('minify_js', 'remove_console')).toBeDefined();
  });

  it('video_convert has no email or upload_* params', () => {
    const names = (task('video_convert').params as Param[]).map((p) => p.name);
    expect(names).not.toContain('email');
    expect(names.filter((n) => n.startsWith('upload_'))).toEqual([]);
  });
});
