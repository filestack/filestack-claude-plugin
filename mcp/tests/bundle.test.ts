import { readdirSync, readFileSync } from 'fs';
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

  it('keeps plugin manifests on the same version as the CHANGELOG', () => {
    const repoRoot = join(MCP_ROOT, '..');
    const read = (rel: string) => JSON.parse(readFileSync(join(repoRoot, rel), 'utf8'));
    const version = read('.claude-plugin/plugin.json').version;
    expect(read('.claude-plugin/marketplace.json').plugins[0].version).toBe(version);
    expect(read('.cursor-plugin/plugin.json').version).toBe(version);
    const changelog = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8');
    expect(changelog.match(/^## (\S+)/m)?.[1]).toBe(version);
  });

  it('ships no demo API key anywhere', () => {
    const repoRoot = join(MCP_ROOT, '..');
    const oldKey = ['APQL', 'lwqrRScGxhw78gs9Wz'].join('');
    const files = [
      '.mcp.json', 'README.md', 'commands/filestack-transform.md', 'mcp/dist/bundle.js',
      ...readdirSync(join(repoRoot, 'skills')).map((d) => `skills/${d}/SKILL.md`),
      ...readdirSync(join(MCP_ROOT, 'src'), { recursive: true })
        .map(String).filter((f) => /\.(ts|json)$/.test(f)).map((f) => `mcp/src/${f}`),
    ];
    for (const f of files) {
      expect({ file: f, hasKey: readFileSync(join(repoRoot, f), 'utf8').includes(oldKey) }).toEqual({ file: f, hasKey: false });
    }
  });

  it('declares the install-time settings the MCP server reads', () => {
    const repoRoot = join(MCP_ROOT, '..');
    const plugin = JSON.parse(readFileSync(join(repoRoot, '.claude-plugin/plugin.json'), 'utf8'));
    const mcp = JSON.parse(readFileSync(join(repoRoot, '.mcp.json'), 'utf8'));
    expect(plugin.userConfig.filestack_api_key).toMatchObject({ type: 'string', required: true });
    expect(plugin.userConfig.filestack_app_secret).toMatchObject({ type: 'string', sensitive: true });
    expect(mcp.mcpServers.filestack.env).toEqual({
      FILESTACK_USER_CONFIG_API_KEY: '${user_config.filestack_api_key}',
      FILESTACK_USER_CONFIG_APP_SECRET: '${user_config.filestack_app_secret}',
    });
  });
});
