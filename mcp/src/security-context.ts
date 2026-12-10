import { hasAppSecret } from './auth';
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
  handle?: string
): Security | null {
  if (explicit?.policy && explicit?.signature) {
    return { policy: explicit.policy, signature: explicit.signature };
  }
  if (!hasAppSecret()) return null;

  const policy = filestackGeneratePolicy({
    call: calls,
    expiry: Math.floor(Date.now() / 1000) + AUTO_POLICY_TTL_SECONDS,
    ...(handle ? { handle } : {}),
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
