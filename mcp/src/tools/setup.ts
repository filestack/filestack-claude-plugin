import fetch from 'node-fetch';
import { getCredentials, SIGNUP_URL, CONFIGURE_COMMAND } from '../auth';
import { ToolResult, success } from '../types';

const PREFETCH_URL = 'https://upload.filestackapi.com/prefetch';

export interface SetupStatus {
  apiKeySet: boolean;
  /** The configured API key (public by design) so it can be written into the app's .env. */
  apiKey: string | null;
  appSecretSet: boolean;
  keyValid: boolean | null;
  blocked: boolean;
  message: string;
}

/**
 * Check the configured API key with the same call the picker makes first
 * (POST upload.filestackapi.com/prefetch). 404 = unknown key, 429 = app blocked
 * (free limit reached or unpaid invoice), 403 = blocked or rejected by the
 * app's domain whitelist.
 */
export async function filestackCheckSetup(): Promise<ToolResult<SetupStatus>> {
  const { apiKey, appSecret } = getCredentials();
  const appSecretSet = appSecret !== null;
  const secretNote = appSecretSet
    ? ' An app secret is configured (not verified: a wrong secret shows up as "signature not valid" errors). It is used for AI analysis, workflows, deleting files and security-enabled apps.'
    : ' No app secret is configured yet; it is needed for AI analysis, workflows, deleting files and security-enabled apps (Developer Portal → Security → App Secret).';

  if (!apiKey) {
    return success({
      apiKeySet: false,
      apiKey: null,
      appSecretSet,
      keyValid: null,
      blocked: false,
      message:
        `No Filestack API key is configured. Get a free key at ${SIGNUP_URL}, ` +
        `then run ${CONFIGURE_COMMAND} in Claude Code, paste it, and restart Claude Code.`,
    });
  }

  try {
    const res = await fetch(PREFETCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apikey: apiKey }),
    });

    if (res.ok) {
      return success({ apiKeySet: true, apiKey, appSecretSet, keyValid: true, blocked: false, message: 'API key works.' + secretNote });
    }
    if (res.status === 404) {
      return success({
        apiKeySet: true, apiKey, appSecretSet, keyValid: false, blocked: false,
        message: `API key not found. Copy it again from the Developer Portal (dev.filestack.com → your app) and update it with ${CONFIGURE_COMMAND}.`,
      });
    }
    if (res.status === 429) {
      return success({
        apiKeySet: true, apiKey, appSecretSet, keyValid: true, blocked: true,
        message: 'The app is blocked: it reached its free-plan limit or has an unpaid invoice. Log in at https://dev.filestack.com/ to upgrade or pay; retrying will not help.',
      });
    }
    if (res.status === 403) {
      return success({
        apiKeySet: true, apiKey, appSecretSet, keyValid: true, blocked: true,
        message: 'The app refused the request: it is blocked, or its domain whitelist (Developer Portal → Security) does not allow this request. Check both at https://dev.filestack.com/.',
      });
    }
    const text = await res.text();
    return success({
      apiKeySet: true, apiKey, appSecretSet, keyValid: null, blocked: false,
      message: `Unexpected response ${res.status}: ${text.slice(0, 200)}`,
    });
  } catch (err: unknown) {
    const e = err as { message?: string };
    return success({
      apiKeySet: true, apiKey, appSecretSet, keyValid: null, blocked: false,
      message: `Could not reach Filestack: ${e.message ?? 'network error'}`,
    });
  }
}
