export const SIGNUP_URL = 'https://dev.filestack.com/signup/free/';
export const CONFIGURE_COMMAND = '/plugin configure filestack-claude-plugin@filestack-plugin';

export interface Credentials {
  apiKey: string | null;
  appSecret: string | null;
}

// Values come from the plugin's install-time settings (userConfig, passed in as
// FILESTACK_USER_CONFIG_*) or, as a fallback, from FILESTACK_API_KEY /
// FILESTACK_APP_SECRET in the environment (Cursor, ~/.claude/settings.json "env").
// An empty value or an unexpanded "${user_config.…}" placeholder counts as unset.
function configured(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.startsWith('${')) return null;
  return trimmed;
}

export function getCredentials(): Credentials {
  return {
    apiKey: configured(process.env.FILESTACK_USER_CONFIG_API_KEY) ?? configured(process.env.FILESTACK_API_KEY),
    appSecret: configured(process.env.FILESTACK_USER_CONFIG_APP_SECRET) ?? configured(process.env.FILESTACK_APP_SECRET),
  };
}

export function hasApiKey(): boolean {
  return getCredentials().apiKey !== null;
}

export function hasAppSecret(): boolean {
  return getCredentials().appSecret !== null;
}
