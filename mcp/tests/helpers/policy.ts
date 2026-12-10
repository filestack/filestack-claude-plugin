import { createHmac } from 'crypto';

export function decodePolicy(policyB64: string): Record<string, unknown> {
  const b64 = decodeURIComponent(policyB64).replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

export function hmacHex(secret: string, policyB64: string): string {
  return createHmac('sha256', secret).update(decodeURIComponent(policyB64)).digest('hex');
}

// Pulls policy/signature out of a ".../security=policy:<P>,signature:<S>/..." path.
export function securityFromPath(path: string): { policy: string; signature: string } | null {
  const m = path.match(/security=policy:([^,/]+),signature:([0-9a-f]+)/);
  return m ? { policy: m[1], signature: m[2] } : null;
}

// Copy of the environment without any real Filestack credentials from the shell.
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const copy = { ...env };
  for (const k of ['FILESTACK_API_KEY', 'FILESTACK_APP_SECRET', 'FILESTACK_USER_CONFIG_API_KEY', 'FILESTACK_USER_CONFIG_APP_SECRET']) {
    delete copy[k];
  }
  return copy;
}
