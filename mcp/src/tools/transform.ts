import fetch from 'node-fetch';
import { getCredentials, hasApiKey } from '../auth';
import { ToolResult, success, toolError, AUTH_ERROR } from '../types';
import { resolveSecurity, securitySegment, urlSecurity, SecurityInput } from '../security-context';
import manifest from './transforms-manifest.json';

const CDN_BASE = 'https://cdn.filestackcontent.com';
const PROCESS_BASE = 'https://process.filestackapi.com';

export interface Transform {
  operation: string;
  params?: Record<string, unknown>;
}

function extractHandle(handleOrUrl: string): string {
  // Accept bare handle or full CDN URL
  if (handleOrUrl.startsWith('https://cdn.filestackcontent.com/')) {
    const parts = handleOrUrl.split('/');
    return parts[parts.length - 1];
  }
  return handleOrUrl;
}

/**
 * Format a parameter value the way filestack-js does (Filelink escapeValue /
 * arrayToString): arrays become [a,b] (nested arrays recurse) and strings
 * containing "/" or "," are wrapped in double quotes, so the CDN parser
 * doesn't split them into separate params or tasks.
 */
export function formatParamValue(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(formatParamValue).join(',')}]`;
  }
  if (typeof value === 'string' && (value.includes('/') || value.includes(','))) {
    return `"${value}"`;
  }
  return String(value);
}

function formatParams(params: Record<string, unknown>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}:${formatParamValue(v)}`)
    .join(',');
}

function buildTransformSegment(t: Transform): string {
  if (!t.params || Object.keys(t.params).length === 0) {
    return t.operation;
  }
  // The SDK emits "cache=false" (bare) to disable CDN caching.
  if (t.operation === 'cache' && t.params.false === true && Object.keys(t.params).length === 1) {
    return 'cache=false';
  }
  return `${t.operation}=${formatParams(t.params)}`;
}

export function filestackTransformUrl(
  handleOrUrl: string,
  transforms: Transform[],
  sec?: SecurityInput
): ToolResult<string> {
  const handle = extractHandle(handleOrUrl);
  if (!handle) {
    return toolError('invalid_input', 'handle or URL is required');
  }
  const { security, error } = urlSecurity(sec, ['read', 'convert'], handle);
  if (error) return error;
  const segments = [
    ...(security ? [securitySegment(security)] : []),
    ...transforms.map(buildTransformSegment),
  ];
  const url = `${CDN_BASE}/${segments.join('/')}/${handle}`;
  return success(url);
}

export async function filestackTransformApply(
  handleOrUrl: string,
  transforms: Transform[],
  storeOptions?: Record<string, unknown>,
  sec?: SecurityInput
): Promise<ToolResult<{ handle: string; url: string }>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const { apiKey } = getCredentials();

  const handle = extractHandle(handleOrUrl);
  const security = resolveSecurity(sec, ['convert', 'store'], handle);
  const segments = [
    ...(security ? [securitySegment(security)] : []),
    ...transforms.map(buildTransformSegment),
  ];

  const storeSegment = storeOptions
    ? `store=${formatParams(storeOptions)}`
    : 'store';

  try {
    const res = await fetch(
      `${PROCESS_BASE}/${apiKey}/${segments.join('/')}/${storeSegment}/${handle}`,
      { method: 'GET' }
    );

    if (!res.ok) {
      const text = await res.text();
      return toolError(res.status, text || res.statusText);
    }
    const data = await res.json() as { handle: string; url: string };
    return success(data);
  } catch (err: unknown) {
    const e = err as { message?: string };
    return toolError(500, `Network error: ${e.message ?? 'Request failed'}`);
  }
}

export function filestackListTransforms(): ToolResult<typeof manifest.transforms> {
  return success(manifest.transforms);
}
