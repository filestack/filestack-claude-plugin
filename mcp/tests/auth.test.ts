import { getCredentials, hasApiKey, hasAppSecret } from '../src/auth';

const CONFIG_VARS = [
  'FILESTACK_API_KEY',
  'FILESTACK_APP_SECRET',
  'FILESTACK_USER_CONFIG_API_KEY',
  'FILESTACK_USER_CONFIG_APP_SECRET',
];

describe('auth', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    for (const v of CONFIG_VARS) delete process.env[v];
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('no hardcoded fallback key', () => {
    expect(hasApiKey()).toBe(false);
    expect(getCredentials()).toEqual({ apiKey: null, appSecret: null });
  });

  it('uses FILESTACK_API_KEY / FILESTACK_APP_SECRET from the environment', () => {
    process.env.FILESTACK_API_KEY = 'AKenv';
    process.env.FILESTACK_APP_SECRET = 'secret-env';
    expect(hasApiKey()).toBe(true);
    expect(hasAppSecret()).toBe(true);
    expect(getCredentials()).toEqual({ apiKey: 'AKenv', appSecret: 'secret-env' });
  });

  it('prefers the userConfig key over FILESTACK_API_KEY', () => {
    process.env.FILESTACK_API_KEY = 'AKenv';
    process.env.FILESTACK_USER_CONFIG_API_KEY = 'AKconfig';
    process.env.FILESTACK_USER_CONFIG_APP_SECRET = 'secret-config';
    expect(getCredentials()).toEqual({ apiKey: 'AKconfig', appSecret: 'secret-config' });
  });

  it('treats an unexpanded user_config placeholder as unset', () => {
    process.env.FILESTACK_USER_CONFIG_API_KEY = '${user_config.filestack_api_key}';
    process.env.FILESTACK_USER_CONFIG_APP_SECRET = '${user_config.filestack_app_secret}';
    expect(hasApiKey()).toBe(false);
    expect(hasAppSecret()).toBe(false);

    process.env.FILESTACK_API_KEY = 'AKenv';
    expect(getCredentials().apiKey).toBe('AKenv');
  });

  it('treats empty values as unset', () => {
    process.env.FILESTACK_USER_CONFIG_API_KEY = '';
    process.env.FILESTACK_API_KEY = '';
    expect(hasApiKey()).toBe(false);
  });
});
