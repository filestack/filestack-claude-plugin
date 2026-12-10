import { readFileSync } from 'fs';
import { join } from 'path';
import { PickerParamsSchema } from 'filestack-js/build/main/schema/picker.schema';

// Content checks for the filestack-sdk-integration skill, verified against the
// picker options schema of the filestack-js version the plugin depends on.
const SKILL_PATH = join(__dirname, '..', '..', '..', 'skills', 'filestack-sdk-integration', 'SKILL.md');
const skill = readFileSync(SKILL_PATH, 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const schema = PickerParamsSchema as any;
const sourceEnum: string[] = schema.properties.fromSources.items.anyOf[0].enum;

const STAYING_ON_3X = '## Staying on filestack-js 3.x';

function section(heading: string): string {
  const start = skill.indexOf(`${heading}\n`);
  if (start < 0) return '';
  const next = skill.indexOf('\n## ', start + heading.length);
  return next < 0 ? skill.slice(start) : skill.slice(start, next);
}

function listAfter(label: string): string[] {
  const match = skill.match(new RegExp(`// ${label}: (.+)$`, 'm'));
  return match ? match[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
}

describe('filestack-sdk-integration skill', () => {
  it('defaults the CDN loader to 4.x.x', () => {
    const cdn = /static\.filestackapi\.com\/filestack-js\/([^/]+)\/filestack\.min\.js/g;
    const matches = [...skill.matchAll(cdn)];
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0][1]).toBe('4.x.x');
    const stayingAt = skill.indexOf(STAYING_ON_3X);
    expect(stayingAt).toBeGreaterThan(0);
    for (const m of matches.filter((x) => x[1] !== '4.x.x')) {
      expect(m[1]).toBe('3.x.x');
      expect(m.index).toBeGreaterThan(stayingAt);
    }
  });

  it('pins npm installs to filestack-js 4', () => {
    expect(skill).toContain('npm install filestack-js@^4');
    expect(skill).not.toMatch(/npm install filestack-js(\s|$)/m);
  });

  it('documents only schema-valid sources', () => {
    const sources = listAfter('fromSources values');
    const legacy = listAfter('Legacy, avoid in new code');
    expect(sources.length).toBeGreaterThan(0);
    for (const s of [...sources, ...legacy]) expect(sourceEnum).toContain(s);
    expect(sources).not.toContain('evernote');
    expect(sources).not.toContain('flickr');
    expect(legacy.sort()).toEqual(['clouddrive', 'instagram', 'picasa']);
    expect([...sources, ...legacy].sort()).toEqual([...sourceEnum].sort());
  });

  it('documents picker 4 options that the SDK accepts', () => {
    const options = section('## Picker 4.x options');
    for (const name of ['miniUploader', 'multipleFileUpload', 'disableDirectoryUpload', 'uploadInBackground', 'googleDriveAppID']) {
      expect(options).toContain(name);
      expect(Object.keys(schema.properties)).toContain(name);
    }
  });

  it('documents removed options that the SDK really removed', () => {
    const removed = section('## Removed in 4.x');
    expect(removed).toContain('googleAppOrigin');
    expect(removed).toContain('autoCropArea');
    expect(schema.properties.googleAppOrigin).toBeUndefined();
    expect(JSON.stringify(schema.properties.transformations)).not.toContain('autoCropArea');
  });

  it('steers around the background-upload onUploadDone gap', () => {
    expect(skill).toContain('uploadInBackground: false');
    expect(skill).toContain('disableTransformer');
  });

  it('react guidance uses filestack-react 7 with peer filestack-js 4', () => {
    expect(skill).toContain('npm install filestack-react@7 filestack-js@^4');
    expect(skill).toContain('PickerOverlay');
    expect(skill).toMatch(/top-level `onUploadDone`[^\n]*`pickerOptions`|`pickerOptions`[^\n]*top-level `onUploadDone`/);
  });

  it('server-side snippet installs tslib and states the Node floor', () => {
    expect(skill).toContain('tslib');
    expect(skill).toContain('20.19');
    expect(skill).toContain('22.12');
  });

  it('keeps existing 3.x projects on 3.x unless asked', () => {
    const behavior = section('## Agent Behavior');
    expect(behavior).toContain('filestack-js@3');
    expect(behavior).toContain('filestack-react 6 or earlier');
    expect(behavior).toMatch(/\bask\b/i);
    expect(behavior).toContain('googleAppOrigin');
    expect(behavior).toContain('uploadInBackground: false');
  });

  it('applies the existing-project rule to edits, not only to new apps', () => {
    const behavior = section('## Agent Behavior');
    const existingRule = behavior.indexOf('already uses Filestack');
    expect(existingRule).toBeGreaterThan(0);
    expect(behavior.slice(existingRule)).toContain('filestack-js@3');
  });

  it('never upgrades React to fit filestack-react 7', () => {
    const behavior = section('## Agent Behavior');
    expect(behavior).toContain('React 18.3');
    expect(behavior).toContain('React without filestack-react');
  });

  it('upgrade checklist covers the background-upload behaviour change', () => {
    expect(section(STAYING_ON_3X)).toContain('uploadInBackground: false');
    expect(section('## Removed in 4.x')).not.toContain('by changing the version only');
  });

  it('frontmatter triggers on filestack-react components', () => {
    const frontmatter = skill.split('---')[1];
    for (const token of ['filestack-react', 'PickerOverlay', 'PickerInline', 'PickerDropPane']) {
      expect(frontmatter).toContain(token);
    }
  });
});
