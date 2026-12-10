export interface ToolSuccess<T> {
  result: T;
  error: null;
}

export interface ToolError {
  result: null;
  error: {
    code: number | string;
    message: string;
  };
}

export type ToolResult<T> = ToolSuccess<T> | ToolError;

export function success<T>(data: T): ToolSuccess<T> {
  return { result: data, error: null };
}

export function toolError(code: number | string, message: string): ToolError {
  return { result: null, error: { code, message } };
}

import { SIGNUP_URL, CONFIGURE_COMMAND } from './auth';

const HOW_TO_CONFIGURE =
  `In Claude Code run ${CONFIGURE_COMMAND} (or open /plugin → Installed → filestack → Configure options) ` +
  'and paste the value, then restart Claude Code. Alternatively set FILESTACK_API_KEY / FILESTACK_APP_SECRET ' +
  'under "env" in ~/.claude/settings.json.';

export const AUTH_ERROR = toolError(
  'auth_required',
  'No Filestack API key is configured. ' +
  `1) Get a free key at ${SIGNUP_URL} (Developer Portal → your app → API Key). ` +
  `2) ${HOW_TO_CONFIGURE}`
);

export const SECRET_ERROR = toolError(
  'auth_required',
  'No Filestack app secret is configured. Find it in the Developer Portal → Security → App Secret. ' +
  HOW_TO_CONFIGURE
);

export function secretRequiredError(operation: string): ToolError {
  return toolError(
    'secret_required',
    `${operation} always requires a security policy signed with your app secret. ` +
    'Find the secret in the Developer Portal → Security → App Secret. ' +
    HOW_TO_CONFIGURE +
    ' (Or pass an explicit policy and signature.)'
  );
}
