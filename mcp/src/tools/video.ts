import fetch from 'node-fetch';
import { getCredentials, hasApiKey } from '../auth';
import { ToolResult, success, toolError, AUTH_ERROR } from '../types';
import { resolveSecurity, securitySegment, SecurityInput } from '../security-context';
import { formatParamValue } from './transform';

const CDN_BASE = 'https://cdn.filestackcontent.com';

// video_convert presets accepted by Filestack. Streaming presets (hls.*, dash.*)
// need custom S3 storage on the app.
export const VIDEO_PRESETS = [
  'aac', 'avc.intra', 'dash.variant', 'dash.variant.audio', 'dash.variant.playlist',
  'h264', 'h264.baseline', 'h264.hi', 'h265', 'h265.4K',
  'hls.variant', 'hls.variant.audio', 'hls.variant.playlist',
  'imx', 'm4a', 'mp3', 'mp4', 'mpeg2', 'mpegps', 'mpegts.h264', 'mpegts.mpeg2',
  'oga', 'ogg', 'ogg.hi', 'prores422', 'thumbnail', 'vorbis',
  'webm', 'webm.hi', 'webm.vp8', 'webm.vp9', 'xdcam',
] as const;

// video_convert parameters accepted by Filestack (besides preset).
export const VIDEO_OPTIONS = [
  'access', 'aspect_mode', 'audio_bitrate', 'audio_channels', 'audio_codec', 'audio_sample_rate',
  'clip_length', 'clip_offset', 'container', 'dash_profile', 'extname', 'filename', 'force', 'fps',
  'height', 'keyframe_interval', 'location', 'mute_audio_tracks', 'path', 'quality', 'segment_time',
  'thumbnail_offset', 'title', 'two_pass', 'upscale', 'video_bitrate',
  'watermark_top', 'watermark_right', 'watermark_bottom', 'watermark_left', 'watermark_url', 'width',
] as const;

export type VideoConvertOptions = Partial<Record<typeof VIDEO_OPTIONS[number], string | number | boolean | Array<string | number>>>;

function isUrl(source: string): boolean {
  return /^https?:\/\//.test(source);
}

function sourceSegment(handleOrUrl: string): string {
  return isUrl(handleOrUrl) ? encodeURIComponent(handleOrUrl) : handleOrUrl;
}

function statusUrl(apiKey: string, uuid: string, handleOrUrl: string, securityPart = ''): string {
  return `${CDN_BASE}/${apiKey}/${securityPart}video_status=uuid:${uuid}/${sourceSegment(handleOrUrl)}`;
}

/**
 * Submit a video transcode job. Async — returns a UUID and a status_url
 * (cdn/<KEY>/video_status=uuid:<UUID>/<source>) to poll with filestack_video_status.
 * The fp.video_converse webhook event also fires on completion.
 */
export async function filestackConvertVideo(
  handleOrUrl: string,
  preset: string,
  options?: VideoConvertOptions,
  sec?: SecurityInput
): Promise<ToolResult<{ uuid: string; status_url: string; timestamp: number }>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const apiKey = getCredentials().apiKey as string;

  if (!handleOrUrl) return toolError('invalid_input', 'handleOrUrl is required');
  if (!(VIDEO_PRESETS as readonly string[]).includes(preset)) {
    return toolError(
      'invalid_input',
      `Unknown preset '${preset}'. Common: h264, mp4, webm, mp3, m4a. Streaming: hls.variant, hls.variant.playlist, dash.variant, dash.variant.playlist (needs custom S3 storage). All: ${VIDEO_PRESETS.join(', ')}`
    );
  }

  const params: string[] = [`preset:${preset}`];
  for (const [k, v] of Object.entries(options ?? {})) {
    if (v === undefined || v === null) continue;
    if (!(VIDEO_OPTIONS as readonly string[]).includes(k)) {
      return toolError('invalid_input', `Unknown video option '${k}'. Valid options: ${VIDEO_OPTIONS.join(', ')}`);
    }
    params.push(`${k}:${formatParamValue(v)}`);
  }

  const external = isUrl(handleOrUrl);
  const security = resolveSecurity(sec, ['convert'], external ? undefined : handleOrUrl);
  const securityPart = security ? `${securitySegment(security)}/` : '';
  const taskSeg = `video_convert=${params.join(',')}`;
  // External URLs need the apikey segment; bare handles do not.
  const url = external
    ? `${CDN_BASE}/${apiKey}/${securityPart}${taskSeg}/${encodeURIComponent(handleOrUrl)}`
    : `${CDN_BASE}/${securityPart}${taskSeg}/${handleOrUrl}`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      const text = await res.text();
      return toolError(res.status, text || res.statusText);
    }
    const data = await res.json() as { uuid?: string; status?: string; timestamp?: number };
    if (!data.uuid) {
      return toolError(500, `Unexpected response shape: ${JSON.stringify(data).slice(0, 200)}`);
    }
    return success({
      uuid: data.uuid,
      status_url: statusUrl(apiKey, data.uuid, handleOrUrl),
      timestamp: data.timestamp ?? Date.now() / 1000,
    });
  } catch (err: unknown) {
    const e = err as { message?: string };
    return toolError(500, `Network error: ${e.message ?? 'Request failed'}`);
  }
}

/**
 * Poll a previously submitted video conversion job:
 * cdn/<KEY>/[security=…/]video_status=uuid:<UUID>/<handle or encoded URL>.
 * The source must be the same handle or URL the job was submitted for.
 */
export async function filestackVideoStatus(
  uuid: string,
  handleOrUrl: string,
  sec?: SecurityInput
): Promise<ToolResult<Record<string, unknown>>> {
  if (!hasApiKey()) return AUTH_ERROR;
  const apiKey = getCredentials().apiKey as string;

  if (!uuid || !/^[a-f0-9-]+$/i.test(uuid)) {
    return toolError('invalid_input', 'uuid must be the UUID returned by filestack_convert_video');
  }
  if (!handleOrUrl) {
    return toolError('invalid_input', 'handleOrUrl is required: the same file handle or URL the conversion was submitted for');
  }

  const security = resolveSecurity(sec, ['convert'], isUrl(handleOrUrl) ? undefined : handleOrUrl);
  const securityPart = security ? `${securitySegment(security)}/` : '';

  try {
    const res = await fetch(statusUrl(apiKey, uuid, handleOrUrl, securityPart));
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
