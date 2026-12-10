import fetch from 'node-fetch';
import { getCredentials, hasApiKey } from '../auth';
import { ToolResult, success, toolError, AUTH_ERROR, secretRequiredError } from '../types';
import { resolveSecurity, securitySegment, withSecretHint, SecurityInput } from '../security-context';

const CDN_BASE = 'https://cdn.filestackcontent.com';

// File-based intelligence tasks (take a handle, return JSON)
const FILE_TASKS = ['tags', 'sfw', 'caption', 'ocr', 'copyright', 'image_sentiment', 'doc_detection'] as const;
// Text-only intelligence tasks (take a text string, no handle)
const TEXT_TASKS = ['text_sentiment'] as const;

type FileTask = typeof FILE_TASKS[number];
type TextTask = typeof TEXT_TASKS[number];

export type IntelligenceTask = FileTask | TextTask;

const ALL_TASKS: readonly string[] = [...FILE_TASKS, ...TEXT_TASKS];

export interface AnalyzeOptions {
  // doc_detection only
  coords?: boolean;
  preprocess?: boolean;
  // text_sentiment only
  text?: string;
  language?: string;
  // Optional explicit security. Every intelligence task always requires a signed
  // policy (calls: read, convert); without these the tool signs one with the app secret.
  policy?: string;
  signature?: string;
}

/**
 * Run a Filestack intelligence task against a file handle (or for text_sentiment, a text string).
 * All tasks resolve to CDN URLs and return JSON.
 *
 * Security: intelligence tasks are always secured on Filestack's side, whatever the
 * app's security setting, so every request carries a policy (calls: read, convert)
 * signed with the app secret — or the explicit options.policy/options.signature.
 */
export async function filestackAnalyze(
  task: string,
  handleOrText: string,
  options?: AnalyzeOptions,
  sec?: SecurityInput
): Promise<ToolResult<Record<string, unknown>>> {
  if (!hasApiKey()) return AUTH_ERROR;

  if (!ALL_TASKS.includes(task)) {
    return toolError('invalid_input', `Unknown task '${task}'. Valid: ${ALL_TASKS.join(', ')}`);
  }
  if (!handleOrText || typeof handleOrText !== 'string') {
    return toolError('invalid_input', task === 'text_sentiment' ? 'text is required' : 'handle is required');
  }

  const isText = task === 'text_sentiment';
  const explicit = sec?.policy && sec?.signature ? sec : options;
  const autoSigned = !(explicit?.policy && explicit?.signature);
  const security = resolveSecurity(explicit, ['read', 'convert'], isText ? undefined : handleOrText);
  if (!security) return secretRequiredError(`The ${task} task`);
  const securitySeg = securitySegment(security);

  let taskSeg: string;
  let pathSuffix: string;
  if (isText) {
    const text = options?.text ?? handleOrText;
    const language = options?.language;
    const escaped = encodeURIComponent(text);
    const langSeg = language ? `,language:${language}` : '';
    taskSeg = `text_sentiment=text:"${escaped}"${langSeg}`;
    pathSuffix = ''; // no handle for text_sentiment
  } else if (task === 'doc_detection') {
    // coords:true returns JSON { coords: { x, y, width, height } }; with coords:false
    // Filestack returns the cropped document image instead of JSON.
    const segs: string[] = [`coords:${options?.coords ?? true}`];
    if (options?.preprocess !== undefined) segs.push(`preprocess:${options.preprocess}`);
    taskSeg = `doc_detection=${segs.join(',')}`;
    pathSuffix = `/${encodeURIComponent(handleOrText)}`;
  } else {
    taskSeg = task;
    pathSuffix = `/${encodeURIComponent(handleOrText)}`;
  }

  const segments = `${securitySeg}/${taskSeg}`;
  const url = `${CDN_BASE}/${segments}${pathSuffix}`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      const text = await res.text();
      return toolError(res.status, withSecretHint(text || res.statusText, autoSigned));
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('json')) {
      const hint = task === 'doc_detection'
        ? ' doc_detection only returns JSON with coords:true; with coords:false it returns the cropped document image (use filestack_transform_url for that).'
        : '';
      return toolError(415, `The ${task} task returned ${contentType || 'a file'} instead of JSON.${hint}`);
    }
    const data = await res.json() as Record<string, unknown>;
    return success(data);
  } catch (err: unknown) {
    const e = err as { message?: string };
    return toolError(500, `Network error: ${e.message ?? 'Request failed'}`);
  }
}

export const INTELLIGENCE_TASKS = ALL_TASKS;
