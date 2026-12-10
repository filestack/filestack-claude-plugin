import { hasAppSecret } from './auth';
import { ToolError, secretRequiredError } from './types';
import { filestackGeneratePolicy, filestackSignPolicy, PolicyCall } from './tools/security';

export interface Security {
  policy: string;
  signature: string;
}

export const AUTO_POLICY_TTL_SECONDS = 3600;

/**
 * Security for a request: the explicit policy/signature pair if given, otherwise
 * a short-lived policy signed locally with the configured app secret, otherwise null.
 * The secret never leaves this machine; only the policy and its signature are sent.
 */
export function resolveSecurity(
  explicit: { policy?: string; signature?: string } | undefined,
  calls: PolicyCall[],
  handle?: string,
  sourceUrl?: string
): Security | null {
  if (explicit?.policy && explicit?.signature) {
    return { policy: explicit.policy, signature: explicit.signature };
  }
  if (!hasAppSecret()) return null;

  const policy = filestackGeneratePolicy({
    call: calls,
    expiry: Math.floor(Date.now() / 1000) + AUTO_POLICY_TTL_SECONDS,
    ...(handle ? { handle } : {}),
    // Policies restrict external sources with a regular expression: match this URL exactly.
    ...(sourceUrl ? { url: `^${sourceUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$` } : {}),
  });
  if (policy.result === null) return null;
  const signature = filestackSignPolicy(policy.result);
  if (signature.result === null) return null;
  return { policy: policy.result, signature: signature.result };
}

/** CDN/processing path segment: security=policy:<P>,signature:<S> */
export function securitySegment(sec: Security): string {
  return `security=policy:${sec.policy},signature:${sec.signature}`;
}

/** Optional security arguments accepted by tools. `signed` applies to URL builders only. */
export interface SecurityInput {
  policy?: string;
  signature?: string;
  signed?: boolean;
}

/**
 * Security for a URL that is handed to the user. Unlike API calls, URLs are only
 * signed when asked (explicit pair, or signed: true), so policies don't leak by default.
 */
export function urlSecurity(
  input: SecurityInput | undefined,
  calls: PolicyCall[],
  handle?: string,
  sourceUrl?: string
): { security: Security | null; error: ToolError | null } {
  if (input?.policy && input?.signature) {
    return { security: { policy: input.policy, signature: input.signature }, error: null };
  }
  if (!input?.signed) return { security: null, error: null };
  const security = resolveSecurity(undefined, calls, handle, sourceUrl);
  return security
    ? { security, error: null }
    : { security: null, error: secretRequiredError('Signing this URL') };
}

/**
 * Add a hint when Filestack rejects a policy the plugin signed with the configured
 * app secret: the most likely cause is a secret from a different app.
 */
export function withSecretHint(message: string, autoSigned: boolean): string {
  if (!autoSigned || !/signature|invalid policy/i.test(message)) return message;
  return `${message} — The app secret configured for the plugin may not match this app ` +
    '(Developer Portal → Security → App Secret).';
}
