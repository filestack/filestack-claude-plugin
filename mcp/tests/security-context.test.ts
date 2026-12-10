import { resolveSecurity, securitySegment } from '../src/security-context';
import { decodePolicy, hmacHex } from './helpers/policy';

const SECRET = 'test-app-secret';

describe('security-context', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.FILESTACK_APP_SECRET;
    delete process.env.FILESTACK_USER_CONFIG_APP_SECRET;
  });
  afterEach(() => { process.env = originalEnv; });

  it('returns explicit policy and signature unchanged', () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    expect(resolveSecurity({ policy: 'P', signature: 'S' }, ['read'], 'H')).toEqual({ policy: 'P', signature: 'S' });
  });

  it('auto-signed policy decodes to the expected calls and handle', () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    const now = Math.floor(Date.now() / 1000);
    const sec = resolveSecurity(undefined, ['read', 'convert'], 'HANDLE123')!;
    const policy = decodePolicy(sec.policy);
    expect(policy.call).toEqual(['read', 'convert']);
    expect(policy.handle).toBe('HANDLE123');
    expect(policy.expiry as number).toBeGreaterThan(now);
    expect(policy.expiry as number).toBeLessThanOrEqual(now + 3601);
    expect(sec.signature).toBe(hmacHex(SECRET, sec.policy));
  });

  it('omits the handle when none is given', () => {
    process.env.FILESTACK_APP_SECRET = SECRET;
    const sec = resolveSecurity(undefined, ['read', 'convert'])!;
    expect(decodePolicy(sec.policy).handle).toBeUndefined();
  });

  it('returns null with no secret and no explicit pair', () => {
    expect(resolveSecurity(undefined, ['read'], 'H')).toBeNull();
    expect(resolveSecurity({ policy: 'P' }, ['read'], 'H')).toBeNull();
  });

  it('formats the CDN security segment', () => {
    expect(securitySegment({ policy: 'P', signature: 'S' })).toBe('security=policy:P,signature:S');
  });
});
