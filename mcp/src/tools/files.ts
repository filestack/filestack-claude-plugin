import fetch from 'node-fetch';
import { stat } from 'fs/promises';
import { getCredentials, hasApiKey } from '../auth';
import { ToolResult, success, toolError, AUTH_ERROR, secretRequiredError } from '../types';
import { resolveSecurity, SecurityInput } from '../security-context';

// Public docs use www.filestackapi.com; api.filestackapi.com also works (same backend)
const API_BASE = 'https://www.filestackapi.com/api';

const HANDLE_RE = /^[a-zA-Z0-9_\-]+$/;

function validateHandle(handle: string): string | null {
  if (!handle || !HANDLE_RE.test(handle)) {
    return 'Invalid file handle. Handles contain only alphanumeric characters, hyphens, and underscores.';
  }
  return null;
}

export interface FileResult {
  handle: string;
  url: string;
  filename: string;
  size?: number;
  type?: string; // MIME type — raw API returns 'type', not 'mimetype'
}

export async function filestackUpload(
  filePath: string,
  storeOptions?: Record<string, unknown>,
  sec?: SecurityInput
): Promise<ToolResult<FileResult>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const { apiKey } = getCredentials();

  // URL-based upload
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) {
    return filestackStoreUrl(filePath, storeOptions, sec);
  }

  // Local file upload via filestack-js. Check the path first: given a string that
  // isn't a readable file, the SDK falls back to decoding it as base64 and may
  // upload those bytes.
  const stats = await stat(filePath).catch(() => null);
  if (!stats || !stats.isFile()) {
    return toolError('invalid_input', `File not found or not a regular file: ${filePath}`);
  }

  // The SDK rejects with the file object ({ status: 'Failed' }); the API error
  // itself is only emitted on the client's 'upload.error' event.
  let apiError: SdkUploadError | undefined;
  try {
    const { init } = await import('filestack-js');
    const client = init(apiKey as string);
    client.on('upload.error', (e: SdkUploadError) => { apiError = e; });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const security = resolveSecurity(sec, ['pick', 'store']) ?? undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await client.upload(filePath, {}, storeOptions as any, undefined, security);
    return success({
      handle: res.handle,
      url: res.url,
      filename: res.filename,
      size: res.size,
      type: res.type,
    });
  } catch (err: unknown) {
    const e = err as { status?: unknown; message?: string };
    const code = apiError?.details?.code ?? (typeof e.status === 'number' ? e.status : 500);
    const reason = apiError?.details?.data?.error;
    return toolError(code, reason ? `Upload failed: ${reason}` : e.message ?? 'Upload failed');
  }
}

interface SdkUploadError {
  message?: string;
  details?: { code?: number; data?: { error?: string } };
}

export async function filestackRetrieve(
  handle: string,
  sec?: SecurityInput
): Promise<ToolResult<Record<string, unknown>>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const err = validateHandle(handle);
  if (err) return toolError('invalid_input', err);
  const { apiKey } = getCredentials();

  try {
    // Signed when the app secret is configured; ignored by Filestack on apps without security.
    const security = resolveSecurity(sec, ['read', 'stat'], handle);
    const auth = security
      ? `&policy=${encodeURIComponent(security.policy)}&signature=${encodeURIComponent(security.signature)}`
      : '';
    const res = await fetch(`${API_BASE}/file/${handle}/metadata?key=${apiKey}${auth}`);
    if (!res.ok) {
      const text = await res.text();
      return toolError(res.status, text || res.statusText);
    }
    const data = await res.json() as Record<string, unknown>;
    return success(data);
  } catch (err: unknown) {
    const e = err as { message?: string };
    return toolError(500, `Network error: ${e.message ?? 'Request failed'}`);
  }
}

export async function filestackDelete(
  handle: string,
  policy?: string,
  signature?: string
): Promise<ToolResult<{ status: string }>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const err = validateHandle(handle);
  if (err) return toolError('invalid_input', err);
  const { apiKey } = getCredentials();

  // Delete always requires a policy with the remove call, even on apps without security.
  const security = resolveSecurity({ policy, signature }, ['remove'], handle);
  if (!security) return secretRequiredError('Deleting a file');
  const url = `${API_BASE}/file/${handle}?key=${apiKey}` +
    `&policy=${encodeURIComponent(security.policy)}&signature=${encodeURIComponent(security.signature)}`;

  try {
    const res = await fetch(url, { method: 'DELETE' });
    if (!res.ok) {
      const text = await res.text();
      return toolError(res.status, text || res.statusText);
    }
    return success({ status: 'ok' });
  } catch (err: unknown) {
    const e = err as { message?: string };
    return toolError(500, `Network error: ${e.message ?? 'Request failed'}`);
  }
}

const STORE_PARAM_KEYS = ['location', 'path', 'container', 'access', 'filename', 'region'] as const;

function pickStoreParams(storeOptions?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!storeOptions) return undefined;
  const picked: Record<string, unknown> = {};
  for (const key of STORE_PARAM_KEYS) {
    if (storeOptions[key] !== undefined) picked[key] = storeOptions[key];
  }
  return picked;
}

/**
 * Store a remote URL as a new Filestack file. Uses filestack-js storeURL, which
 * calls the processing API (/process) and returns the new handle.
 */
export async function filestackStoreUrl(
  sourceUrl: string,
  storeOptions?: Record<string, unknown>,
  sec?: SecurityInput
): Promise<ToolResult<FileResult>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const { apiKey } = getCredentials();

  try {
    const { init } = await import('filestack-js');
    const client = init(apiKey as string);
    const security = resolveSecurity(sec, ['store', 'convert']) ?? undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await client.storeURL(sourceUrl, pickStoreParams(storeOptions) as any, undefined, security) as Record<string, unknown>;
    return success({
      handle: res.handle as string,
      url: res.url as string,
      filename: res.filename as string,
      size: res.size as number | undefined,
      type: (res.type ?? res.mimetype) as string | undefined,
    });
  } catch (err: unknown) {
    const e = err as { message?: string; response?: { status?: number; data?: unknown } };
    if (e.response?.status) {
      const data = e.response.data as { error?: string } | string | undefined;
      const reason = typeof data === 'string' ? data : data?.error ?? e.message ?? 'request failed';
      return toolError(e.response.status, `Store failed: ${reason}`);
    }
    return toolError(500, e.message ?? 'Store failed');
  }
}
