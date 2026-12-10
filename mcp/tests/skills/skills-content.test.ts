import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

// Content checks that pin Filestack facts the skills teach Claude.
const ROOT = join(__dirname, '..', '..', '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const skill = (name: string) => read(`skills/${name}/SKILL.md`);
const OLD_DEMO_KEY = ['APQL', 'lwqrRScGxhw78gs9Wz'].join('');

function section(md: string, heading: string): string {
  const start = md.indexOf(`${heading}\n`);
  if (start < 0) return '';
  const next = md.indexOf('\n## ', start + heading.length);
  return next < 0 ? md.slice(start) : md.slice(start, next);
}

describe('filestack-security skill', () => {
  const md = existsSync(join(ROOT, 'skills/filestack-security/SKILL.md')) ? skill('filestack-security') : '';

  it('exists with a trigger description', () => {
    expect(md).toMatch(/^---\nname: filestack-security\ndescription: >/);
  });

  it('teaches server-side signing and client use', () => {
    for (const token of ['makeSecurity', 'clientOptions', 'setSecurity', 'security=policy:', 'from filestack import Client, Security']) {
      expect(md).toContain(token);
    }
    // Policies must be URL-safe base64 (Filestack's Go services reject + and /).
    expect(md).toContain(".replace(/\\+/g, '-').replace(/\\//g, '_')");
  });

  it('says AI tasks, workflows and delete always need a policy', () => {
    expect(md).toMatch(/always/i);
    for (const token of ['AI', 'workflow', 'delete']) expect(md).toContain(token);
  });

  it('keeps the app secret out of browser code', () => {
    expect(md).toContain('VITE_');
    expect(md).toContain('NEXT_PUBLIC_');
    expect(md).toMatch(/never/i);
  });
});

describe('filestack-sdk-integration skill', () => {
  const md = skill('filestack-sdk-integration');

  it('has no demo key and no fallback key', () => {
    expect(md).not.toContain(OLD_DEMO_KEY);
    expect(md).not.toMatch(/\?\?\s*'[A-Za-z0-9]{20,}'/);
  });

  it('onboards the user with their own key', () => {
    expect(md).toContain('filestack_check_setup');
    expect(md).toContain('.env');
    expect(md).toContain('.gitignore');
    expect(md).toContain('https://dev.filestack.com/signup/free/');
  });

  it('describes the domain whitelist correctly', () => {
    expect(md).not.toMatch(/won't open from localhost/);
    expect(md).toMatch(/whitelist[^\n]*off by default/i);
  });

  it('explains where upload errors are reported', () => {
    expect(md).toContain("client.on('upload.error'");
  });
});

describe('filestack-error-diagnosis skill', () => {
  const md = skill('filestack-error-diagnosis');

  it('covers blocked apps and plan permissions', () => {
    expect(md).toContain('Application blocked');
    expect(md).toContain("You don't have permission to perform this task");
    expect(md).toContain('application not found');
  });

  it('treats 429 as a blocked app, not only rate limiting', () => {
    const row = md.split('\n').find((l) => l.startsWith('| 429'))!;
    expect(row).toMatch(/blocked/i);
  });

  it('checks the key with filestack_check_setup, not a metadata call', () => {
    expect(md).toContain('filestack_check_setup');
    expect(md).not.toMatch(/metadata\?key=/);
  });

  it('explains security-required errors for AI tasks and workflows', () => {
    expect(section(md, '## HTTP Error Code Reference') + md).toContain('security required for tasks');
  });
});
