#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';

import { filestackUpload, filestackRetrieve, filestackDelete, filestackStoreUrl } from './tools/files';
import { filestackTransformUrl, filestackTransformApply, filestackListTransforms } from './tools/transform';
import {
  filestackGeneratePolicy,
  filestackSignPolicy,
  filestackGenerateSignedUrl,
} from './tools/security';
import { filestackAnalyze } from './tools/intelligence';
import { filestackConvertDocument } from './tools/document';
import { filestackConvertVideo, filestackVideoStatus, VIDEO_PRESETS, VIDEO_OPTIONS } from './tools/video';
import { filestackZipFiles } from './tools/archive';
import { filestackScreenshotUrl } from './tools/capture';
import { filestackRunWorkflow } from './tools/workflow';
import { filestackVerifyWebhookSignature, filestackSignWebhookPayload } from './tools/webhook';
import { filestackCheckSetup } from './tools/setup';
import { toolError } from './types';

// Optional security arguments. API tools sign automatically when the app secret is
// configured; URL builders sign only when asked (signed: true) so policies don't leak.
const API_SECURITY_PROPS = {
  policy: { type: 'string', description: 'Optional explicit base64 security policy. Omit to sign automatically when the app secret is configured (needed only if app security is enabled).' },
  signature: { type: 'string', description: 'Optional explicit HMAC-SHA256 hex signature for the policy.' },
};
const URL_SECURITY_PROPS = {
  ...API_SECURITY_PROPS,
  signed: { type: 'boolean', description: 'Add a short-lived (1 hour) signed security segment to the URL using the app secret (calls: read, convert). Needed when app security is enabled. Default false.' },
};

const TOOLS: Tool[] = [
  {
    name: 'filestack_check_setup',
    description: 'Check the Filestack setup: is an API key configured, is it valid, is the app blocked, and is an app secret configured. Run this first, and whenever calls fail with 403/404/429.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'filestack_upload',
    description: 'Upload a local file or remote URL to Filestack. Returns { handle, url, filename, size, type }.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Local file path or remote URL to upload' },
        storeOptions: { type: 'object', description: 'Optional storage options (location, path, container, access)' },
        ...API_SECURITY_PROPS,
      },
      required: ['filePath'],
    },
  },
  {
    name: 'filestack_retrieve',
    description: 'Retrieve metadata for a Filestack file handle',
    inputSchema: {
      type: 'object',
      properties: { handle: { type: 'string', description: 'Filestack file handle' }, ...API_SECURITY_PROPS },
      required: ['handle'],
    },
  },
  {
    name: 'filestack_delete',
    description: 'Delete a stored file by handle. Always requires a security policy: signed automatically when the app secret is configured, or pass policy + signature. (Policy calls: remove.)',
    inputSchema: {
      type: 'object',
      properties: {
        handle: { type: 'string' },
        policy: { type: 'string', description: 'Optional explicit base64 policy (call: remove). Omit to sign automatically with the app secret.' },
        signature: { type: 'string', description: 'Optional explicit HMAC-SHA256 hex signature for the policy.' },
      },
      required: ['handle'],
    },
  },
  {
    name: 'filestack_store_url',
    description: 'Fetch a remote URL and store it as a new Filestack file. Returns { handle, url, filename, size, type }.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceUrl: { type: 'string', description: 'Remote URL to store' },
        storeOptions: { type: 'object', description: 'Optional: location (s3, gcs, azure, dropbox, rackspace), path, container, access (public/private), filename, region' },
        ...API_SECURITY_PROPS,
      },
      required: ['sourceUrl'],
    },
  },
  {
    name: 'filestack_transform_url',
    description: 'Build a Filestack CDN transformation URL (pure — no API call, no key required)',
    inputSchema: {
      type: 'object',
      properties: {
        handleOrUrl: { type: 'string', description: 'File handle or full CDN URL' },
        transforms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              operation: { type: 'string' },
              params: { type: 'object' },
            },
            required: ['operation'],
          },
        },
        ...URL_SECURITY_PROPS,
      },
      required: ['handleOrUrl', 'transforms'],
    },
  },
  {
    name: 'filestack_transform_apply',
    description: 'Apply transformations to a file and store the result, returning a new handle',
    inputSchema: {
      type: 'object',
      properties: {
        handleOrUrl: { type: 'string' },
        transforms: { type: 'array', items: { type: 'object' } },
        storeOptions: { type: 'object' },
        ...API_SECURITY_PROPS,
      },
      required: ['handleOrUrl', 'transforms'],
    },
  },
  {
    name: 'filestack_list_transforms',
    description: 'List all available Filestack transformation operations with their parameters',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'filestack_generate_policy',
    description: 'Generate a base64-encoded Filestack security policy',
    inputSchema: {
      type: 'object',
      properties: {
        call: {
          description: 'Permission(s) to grant. Valid values: pick, read, stat, write, writeUrl, store, convert, remove, exif, runWorkflow',
          oneOf: [
            { type: 'string' },
            { type: 'array', items: { type: 'string' } },
          ],
        },
        expiry: { type: 'number', description: 'Unix timestamp (seconds) when the policy expires' },
        handle: { type: 'string', description: 'Restrict policy to a specific file handle' },
        url: { type: 'string', description: 'Restrict writeUrl/store to a specific source URL or regex' },
        path: { type: 'string', description: 'Restrict policy to a path prefix' },
        container: { type: 'string', description: 'Restrict policy to a storage container' },
        minSize: { type: 'number', description: 'Minimum file size in bytes' },
        maxSize: { type: 'number', description: 'Maximum file size in bytes' },
      },
      required: ['call', 'expiry'],
    },
  },
  {
    name: 'filestack_sign_policy',
    description: 'Sign a base64-encoded policy with HMAC-SHA256 using FILESTACK_APP_SECRET from env',
    inputSchema: {
      type: 'object',
      properties: { policy: { type: 'string', description: 'Base64-encoded policy from filestack_generate_policy' } },
      required: ['policy'],
    },
  },
  {
    name: 'filestack_generate_signed_url',
    description: 'Generate a policy, sign it, and return a fully signed CDN URL in one step',
    inputSchema: {
      type: 'object',
      properties: {
        handle: { type: 'string' },
        call: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        expiry: { type: 'number' },
        url: { type: 'string', description: 'Restrict writeUrl/store to a specific source URL or regex' },
        container: { type: 'string' },
        path: { type: 'string' },
        minSize: { type: 'number' },
        maxSize: { type: 'number' },
      },
      required: ['handle', 'call', 'expiry'],
    },
  },
  {
    name: 'filestack_analyze',
    description: 'Run a Filestack intelligence (AI/ML) task: tags, sfw, caption, ocr, copyright, image_sentiment, doc_detection, or text_sentiment. Returns task-specific JSON. Always requires a security policy: signed automatically when the app secret is configured, or pass policy + signature. (Policy calls: read, convert.) The app\'s plan must include the task, otherwise Filestack returns 403 "You don\'t have permission to perform this task".',
    inputSchema: {
      type: 'object',
      properties: {
        task: {
          type: 'string',
          enum: ['tags', 'sfw', 'caption', 'ocr', 'copyright', 'image_sentiment', 'doc_detection', 'text_sentiment'],
          description: 'Which intelligence task to run',
        },
        handleOrText: {
          type: 'string',
          description: 'File handle for file-based tasks; raw text for text_sentiment',
        },
        options: {
          type: 'object',
          description: 'Task-specific options: doc_detection (coords — default true, returns { coords: { x, y, width, height } }; preprocess); text_sentiment (text, language).',
        },
        ...API_SECURITY_PROPS,
      },
      required: ['task', 'handleOrText'],
    },
  },
  {
    name: 'filestack_convert_document',
    description: 'Convert documents between formats (DOC/DOCX/PPT/XLSX/ODT/HTML/etc. -> PDF/image/other) via Filestack output transform. Returns the CDN URL of the converted file.',
    inputSchema: {
      type: 'object',
      properties: {
        handleOrUrl: { type: 'string', description: 'Source file handle or external URL' },
        format: {
          type: 'string',
          enum: ['pdf', 'doc', 'docx', 'odt', 'ppt', 'pptx', 'odp', 'xls', 'xlsx', 'ods', 'html', 'txt', 'jpg', 'pjpg', 'png', 'webp', 'svg'],
          description: 'Target format',
        },
        options: {
          type: 'object',
          description: 'Optional: page (PDF page to extract), density (DPI), quality, pageformat (a4/letter/etc.), pageorientation, secure',
        },
        ...URL_SECURITY_PROPS,
      },
      required: ['handleOrUrl', 'format'],
    },
  },
  {
    name: 'filestack_convert_video',
    description: 'Submit a video transcode job (async). Returns a UUID and status_url. Poll with filestack_video_status (pass the same handleOrUrl), or configure a webhook for the fp.video_converse event.',
    inputSchema: {
      type: 'object',
      properties: {
        handleOrUrl: { type: 'string' },
        preset: {
          type: 'string',
          enum: [...VIDEO_PRESETS],
          description: 'Output preset. Common: h264, mp4, webm, mp3, m4a. Streaming: hls.variant, hls.variant.playlist, dash.variant, dash.variant.playlist (streaming needs custom S3 storage on the app).',
        },
        options: {
          type: 'object',
          description: `Optional video_convert params: ${VIDEO_OPTIONS.join(', ')}. Storage: location (s3/gcs/azure/dropbox/rackspace), path, container, access, filename.`,
        },
        ...API_SECURITY_PROPS,
      },
      required: ['handleOrUrl', 'preset'],
    },
  },
  {
    name: 'filestack_video_status',
    description: 'Poll the status of a video conversion job. Needs the UUID and the same file handle or URL the job was submitted for.',
    inputSchema: {
      type: 'object',
      properties: {
        uuid: { type: 'string', description: 'UUID returned by filestack_convert_video' },
        handleOrUrl: { type: 'string', description: 'The file handle or URL the conversion was submitted for' },
        ...API_SECURITY_PROPS,
      },
      required: ['uuid', 'handleOrUrl'],
    },
  },
  {
    name: 'filestack_zip_files',
    description: 'Build a CDN URL that bundles a list of file handles into a single ZIP archive. Pure URL construction — no API call until the URL is fetched. Note: with signed: true the policy cannot be limited to these files, so the link grants read access to the whole app for 1 hour.',
    inputSchema: {
      type: 'object',
      properties: {
        handles: {
          type: 'array',
          items: { type: 'string' },
          description: 'File handles to bundle (max 100)',
        },
        ...URL_SECURITY_PROPS,
      },
      required: ['handles'],
    },
  },
  {
    name: 'filestack_screenshot_url',
    description: 'Build a CDN URL that captures a screenshot of a target web page. Pure URL construction.',
    inputSchema: {
      type: 'object',
      properties: {
        targetUrl: { type: 'string', description: 'Full http(s) URL to capture' },
        options: {
          type: 'object',
          description: 'Optional: agent (desktop/mobile), mode (all/window), width, height, delay (ms), orientation (portrait/landscape), device (mobile profile)',
        },
        ...URL_SECURITY_PROPS,
      },
      required: ['targetUrl'],
    },
  },
  {
    name: 'filestack_run_workflow',
    description: 'Run a saved Filestack Workflow against a file handle or URL. Workflows are designed in dev.filestack.com -> Workflows and identified by UUID. Always requires a security policy: signed automatically when the app secret is configured, or pass policy + signature. (Policy calls: convert, runWorkflow.)',
    inputSchema: {
      type: 'object',
      properties: {
        handleOrUrl: { type: 'string' },
        workflowId: { type: 'string', description: 'Workflow UUID from dev.filestack.com -> Workflows' },
        options: {
          type: 'object',
          description: 'Optional explicit security: { policy, signature } with calls convert and runWorkflow (top-level policy/signature also work). Omit to sign automatically with the app secret.',
        },
        ...API_SECURITY_PROPS,
      },
      required: ['handleOrUrl', 'workflowId'],
    },
  },
  {
    name: 'filestack_verify_webhook_signature',
    description: 'Verify a Filestack webhook HMAC-SHA256 signature locally — no network call. Returns { valid, expected }. Use to authenticate incoming webhook requests in your receiver.',
    inputSchema: {
      type: 'object',
      properties: {
        rawBody: { type: 'string', description: 'Raw request body (exact bytes, before any JSON parsing)' },
        fsSignature: { type: 'string', description: 'FS-Signature header value' },
        fsTimestamp: { type: 'string', description: 'FS-Timestamp header value' },
        webhookSecret: { type: 'string', description: 'Per-webhook secret from dev.filestack.com' },
      },
      required: ['rawBody', 'fsSignature', 'fsTimestamp', 'webhookSecret'],
    },
  },
  {
    name: 'filestack_sign_webhook_payload',
    description: 'Generate FS-Signature and FS-Timestamp headers for a webhook body (for testing your own webhook receiver locally).',
    inputSchema: {
      type: 'object',
      properties: {
        body: { type: 'string', description: 'Raw JSON body string' },
        webhookSecret: { type: 'string' },
        timestamp: { type: 'number', description: 'Optional unix timestamp; defaults to now' },
      },
      required: ['body', 'webhookSecret'],
    },
  },
];

const server = new Server(
  { name: 'filestack-mcp', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = (args ?? {}) as Record<string, unknown>;
  const sec = { policy: a.policy as string | undefined, signature: a.signature as string | undefined, signed: a.signed === true };

  let result: unknown;

  try {
    switch (name) {
      case 'filestack_check_setup':
        result = await filestackCheckSetup();
        break;
      case 'filestack_upload':
        result = await filestackUpload(a.filePath as string, a.storeOptions as Record<string, unknown>, sec);
        break;
      case 'filestack_retrieve':
        result = await filestackRetrieve(a.handle as string, sec);
        break;
      case 'filestack_delete':
        result = await filestackDelete(a.handle as string, a.policy as string, a.signature as string);
        break;
      case 'filestack_store_url':
        result = await filestackStoreUrl(a.sourceUrl as string, a.storeOptions as Record<string, unknown>, sec);
        break;
      case 'filestack_transform_url':
        result = filestackTransformUrl(a.handleOrUrl as string, a.transforms as Parameters<typeof filestackTransformUrl>[1], sec);
        break;
      case 'filestack_transform_apply':
        result = await filestackTransformApply(a.handleOrUrl as string, a.transforms as Parameters<typeof filestackTransformApply>[1], a.storeOptions as Record<string, unknown>, sec);
        break;
      case 'filestack_list_transforms':
        result = filestackListTransforms();
        break;
      case 'filestack_generate_policy':
        result = filestackGeneratePolicy(a as unknown as Parameters<typeof filestackGeneratePolicy>[0]);
        break;
      case 'filestack_sign_policy':
        result = filestackSignPolicy(a.policy as string);
        break;
      case 'filestack_generate_signed_url':
        result = filestackGenerateSignedUrl(a.handle as string, a as unknown as Parameters<typeof filestackGenerateSignedUrl>[1]);
        break;
      case 'filestack_analyze':
        result = await filestackAnalyze(
          a.task as string,
          a.handleOrText as string,
          a.options as Parameters<typeof filestackAnalyze>[2],
          sec,
        );
        break;
      case 'filestack_convert_document':
        result = await filestackConvertDocument(
          a.handleOrUrl as string,
          a.format as string,
          a.options as Parameters<typeof filestackConvertDocument>[2],
          sec,
        );
        break;
      case 'filestack_convert_video':
        result = await filestackConvertVideo(
          a.handleOrUrl as string,
          a.preset as string,
          a.options as Parameters<typeof filestackConvertVideo>[2],
          sec,
        );
        break;
      case 'filestack_video_status':
        result = await filestackVideoStatus(a.uuid as string, a.handleOrUrl as string, sec);
        break;
      case 'filestack_zip_files':
        result = filestackZipFiles(a.handles as string[], sec);
        break;
      case 'filestack_screenshot_url':
        result = filestackScreenshotUrl(
          a.targetUrl as string,
          a.options as Parameters<typeof filestackScreenshotUrl>[1],
          sec,
        );
        break;
      case 'filestack_run_workflow':
        result = await filestackRunWorkflow(
          a.handleOrUrl as string,
          a.workflowId as string,
          a.options as Parameters<typeof filestackRunWorkflow>[2],
          sec,
        );
        break;
      case 'filestack_verify_webhook_signature':
        result = filestackVerifyWebhookSignature(
          a.rawBody as string,
          a.fsSignature as string,
          a.fsTimestamp as string,
          a.webhookSecret as string,
        );
        break;
      case 'filestack_sign_webhook_payload':
        result = filestackSignWebhookPayload(
          a.body as string,
          a.webhookSecret as string,
          a.timestamp as number | undefined,
        );
        break;
      default:
        result = toolError('unknown_tool', `Unknown tool: ${name}`);
    }
  } catch (err: unknown) {
    const e = err as { message?: string };
    result = toolError('internal', e.message ?? 'Unexpected error');
  }

  const content: Array<{ type: 'text'; text: string }> = [
    { type: 'text', text: JSON.stringify(result) },
  ];

  return { content };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
