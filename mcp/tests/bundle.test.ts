import { readFileSync } from 'fs';
import { join } from 'path';

const MCP_ROOT = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(MCP_ROOT, 'package.json'), 'utf8'));

describe('MCP bundle packaging', () => {
  it('bundles filestack-js instead of marking it external', () => {
    expect(pkg.scripts.bundle).not.toContain('--external:filestack-js');
  });

  it('declares filestack-js 4.x and tslib', () => {
    expect(pkg.dependencies['filestack-js']).toMatch(/^\^4\./);
    expect(pkg.dependencies.tslib).toBeDefined();
  });

  it('ships a bundle that does not load filestack-js at runtime', () => {
    const bundle = readFileSync(join(MCP_ROOT, 'dist', 'bundle.js'), 'utf8');
    expect(bundle).not.toContain('import("filestack-js")');
    expect(bundle).not.toContain('require("filestack-js")');
  });

  it('keeps plugin manifests on the same version', () => {
    const repoRoot = join(MCP_ROOT, '..');
    const read = (rel: string) => JSON.parse(readFileSync(join(repoRoot, rel), 'utf8'));
    expect(read('.claude-plugin/plugin.json').version).toBe('1.4.0');
    expect(read('.claude-plugin/marketplace.json').plugins[0].version).toBe('1.4.0');
    expect(read('.cursor-plugin/plugin.json').version).toBe('1.4.0');
  });
});
