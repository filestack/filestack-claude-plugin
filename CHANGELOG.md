# Changelog

## 1.4.0

Two themes. First, **Picker 4 by default**: code the plugin generates now uses filestack-js 4.x, which loads Picker 4 (folder upload, mini uploader, pause and resume, and Google's own pickers for Google Drive and Google Photos). Second, **everything the plugin teaches or does was checked against Filestack's behaviour**, so that someone with no coding background can complete a full integration through Claude.

### Breaking

- **No built-in demo key.** The plugin now asks for your Filestack API key when you install it, and optionally your app secret, which is stored securely. Change them with `/plugin configure filestack-claude-plugin@filestack-plugin` (or `/plugin` → Installed → Configure options). A shared demo key has usage limits and is not suitable for real integrations, so every call now runs against your own Filestack app. Cursor and older Claude Code versions can keep using the `FILESTACK_API_KEY` / `FILESTACK_APP_SECRET` environment variables.
- **`filestack_video_status` now needs `handleOrUrl`:** the same source the conversion was submitted for.

### Added

- **`filestack_check_setup`:** checks that the API key is configured and valid, whether the app is blocked (free-plan limit reached or unpaid invoice), and whether an app secret is configured.
- **Automatic signing.** When the app secret is configured, the tools sign their own requests with a short-lived policy. The secret never leaves your machine. Every tool also accepts an explicit `policy` + `signature`. URL builders (`transform_url`, `convert_document`, `zip_files`, `screenshot_url`) sign only when asked (`signed: true`).
- **New `filestack-security` skill:**
  - when a signed policy is needed;
  - keeping the app secret on the server;
  - signing policies in Node.js and Python;
  - using them with `filestack.init`, `setSecurity` and filestack-react `clientOptions`;
  - signed URLs;
  - server-side AI, workflow and delete calls.

### Changed

- **`filestack-sdk-integration` skill defaults to filestack-js 4.x.**
  - The CDN loader uses `filestack-js/4.x.x/filestack.min.js`, and npm installs use `filestack-js@^4`.
  - Projects already on filestack-js 3.x stay on 3.x unless you agree to upgrade. That covers 3.x used directly, through filestack-react 6 or earlier, or from a 3.x CDN build.
  - The upgrade steps cover the two options 4.x rejects (`googleAppOrigin`, `transformations.crop.autoCropArea`) and the one behaviour change (`uploadInBackground: false`).
  - React is never upgraded to fit filestack-react 7.
- **React defaults to filestack-react 7** (`PickerOverlay`, `PickerInline`, `PickerDropPane`, `FilestackProvider`) with its peer `filestack-js@^4`. Next.js gets an App Router picker page.
- **Generated apps read the user's own key from `.env`,** which is kept out of git, with no fallback key. The app secret stays server-side.
- **The Picker 4 options are documented,** and the `fromSources` list matches the SDK. Retired sources are marked legacy.
- **Node.js server snippets install `tslib`** and state the Node.js floor (20.19+ or 22.12+).
- **The MCP server uses filestack-js 4.x** (`^4.3.9`), bundled into `mcp/dist/bundle.js`.

### Fixed

**MCP tools**
- **`filestack_upload` with a local path failed in installed plugins** with `Cannot find package 'filestack-js'`. The SDK is now bundled. Errors are specific: a missing path returns `invalid_input`, and API failures report their status and reason.
- **`filestack_store_url`** (and `filestack_upload` of a URL) **stored the JSON request body as `untitled.json`** and reported success. It now stores through the SDK's `storeURL` and returns the new handle.
- **`filestack_analyze` and `filestack_run_workflow` failed with 403 on every app:** Filestack always requires a signed policy for AI tasks and workflows. **`filestack_delete` failed the same way:** delete always needs a `remove` policy. All three now sign automatically when the app secret is set, and explain how to add it when it isn't.
- **`filestack_video_status` polled a URL that never returns job status.** It now uses `video_status=uuid:<UUID>` on the source.
- **Video presets:** `filestack_convert_video` offered `hls`/`dash` presets and an `email` option that don't exist. Presets are validated now; streaming uses `hls.variant…`/`dash.variant…`.
- **Transform URLs broke on arrays and paths.** Arrays lost their brackets, and values containing `/` or `,` weren't quoted, so crop, watermark position, collage, PDF pages and store paths produced URLs Filestack rejects.
- **`doc_detection` reported a "Network error".** It returned an image because `coords` defaults to false on Filestack. The tool now requests coordinates by default.
- **Transform list:** `output` gains `strip` (reliable EXIF/GPS removal). Wrong parameters were fixed for `cache`, `minify_js`, `resize` `align` and the `oil_paint` range.
- **Upload, retrieve, store-from-URL and transform-and-store failed once app security was turned on,** because there was no way to pass a policy. They now accept one, and sign automatically when the app secret is set.

**Skills**
- **The Express webhook verifier rejected every genuine webhook.** It read `req.rawBody`, which Express never sets. It now verifies the raw body Buffer. The skill also explains that a webhook which keeps failing is turned off and must be saved again.
- **AI result shapes were wrong for 5 tasks:** `image_sentiment`, `text_sentiment`, `copyright`, `doc_detection` and `ocr`. The workflow webhook example read `job` instead of `jobid`.
- **Error diagnosis:**
  - 429 means the app is blocked, not rate limiting; only deletes are rate-limited.
  - Added "Application blocked", "You don't have permission to perform this task", "security required for tasks", and the unknown-key responses.
  - The key check now really tests the key.
- **The domain whitelist was described as required.** It is optional and off by default; turning it on blocks every unlisted origin.
- **App examples no longer call MCP tools.** They use server-side code instead.
- **The skill listed `evernote` and `flickr` as picker sources,** which the SDK silently drops.

### Tests

- Packaging:
  - filestack-js is bundled, not external;
  - no demo key ships in any file;
  - the install-time settings match what the MCP server reads;
  - the manifest versions match the CHANGELOG.
- Unit tests:
  - credentials handling;
  - `filestack_check_setup`;
  - automatic signing and the policy contents for each tool;
  - `storeURL`;
  - transform formatting;
  - video status and presets;
  - `doc_detection`.
- Content tests check the skills and README against the installed SDK's picker schema and against the facts above.

## 1.3.0

Comprehensive Filestack coverage release. The plugin now exposes 19 MCP tools (was 10) covering intelligence, document conversion, video transcoding, archives, screenshots, workflows, and webhook helpers — alongside the existing file ops, transforms, and security tools.

### New MCP tools (9)

**Intelligence (AI/ML)** — one unified entry point for 8 backed-by-Rekognition/Vision/Comprehend tasks:

- `filestack_analyze` — `task: tags | sfw | caption | ocr | copyright | image_sentiment | doc_detection | text_sentiment`. Returns task-specific JSON. (Video intelligence — `video_sfw`, `video_tagging` — remains workflow-only.)

**Document conversion**:

- `filestack_convert_document` — convert between DOC, DOCX, ODT, PPT, PPTX, ODP, XLS, XLSX, ODS, HTML, TXT, PDF and image formats (JPG, PJPG, PNG, WebP, SVG). Backed by Filestack's `output` transform task.

**Video** (async):

- `filestack_convert_video` — submit a Telestream transcode job. Returns `{ uuid, status_url }`. Accepts presets (`h264`, `hls`, `dash`, `mp3`, `mp4`, `m4a`, `webm`, etc.) plus width/height/fps/bitrates/clip-offsets/watermark.
- `filestack_video_status` — poll a previously submitted job.

**Archive / capture**:

- `filestack_zip_files` — bundle up to 100 handles into a single ZIP CDN URL.
- `filestack_screenshot_url` — capture a screenshot of any web URL. Supports desktop/mobile agents, viewport sizing, capture delay, device profiles.

**Workflows**:

- `filestack_run_workflow` — invoke a saved workflow (created in `dev.filestack.com → Workflows`) by UUID. Handles bare and security-signed invocation. Covers the workflow-only capabilities: virus detection, video intelligence, phishing detection, multi-step automated pipelines.

**Webhook helpers** (pure local crypto, no API calls):

- `filestack_verify_webhook_signature` — constant-time HMAC-SHA256 verification of `FS-Signature` over `"{FS-Timestamp}.{body}"`. Drop into a receiver to authenticate incoming Filestack webhooks.
- `filestack_sign_webhook_payload` — generate `FS-Signature` and `FS-Timestamp` for a given body + secret. For testing your own webhook receiver locally without a real upload event.

### New skills (2)

- **`filestack-intelligence`** — when to use each AI/ML task, output shapes, moderation pipeline patterns, OCR / caption / sentiment use cases, policy `call` requirements (`convert` needed), why intelligence results are CDN-cached.
- **`filestack-workflow-design`** — direct CDN task vs Workflow decision matrix, designing workflows in the Developer Portal, 4 common patterns (moderation, document processing, video pipeline, virus gate), invocation via `filestack_run_workflow`, picker-driven triggering via `storeTo.workflows`, `fs.workflow` webhook event handling.

### Tests

20 new unit tests across `intelligence`, `archive`, `capture`, `workflow`, and `webhook`. Total: 58 passing (was 38), 5 integration tests skipped (require `FILESTACK_INTEGRATION=1`).

### Scope notes

Out of scope for this release (genuinely cannot be done as MCP tools):

- Interactive picker widget — requires browser DOM + OAuth redirects. Setup pattern remains documented in `filestack-sdk-integration` skill.
- Webhook CRUD via REST — Filestack does not expose a public registration endpoint; only the Developer Portal UI works. Documented in `filestack-webhook-setup` skill.
- Admin / billing / management APIs — internal endpoints gated by admin auth.

## 1.2.4

Transforms manifest expansion — `filestack_list_transforms` now documents **58 transforms** across image, decorative, face, intelligence, document, video, capture, archive, code, format, storage, and delivery categories (was 14 image-only transforms).

New entries beyond the original 14:

- **Image processing**: `smart_crop`, `quality`, `pjpg`, `auto_image`, `no_metadata`, `imagesize`, `upscale`, `redeye`, `blackwhite`, `negative`, `oil_paint`, `ascii`, `modulate`, `partial_blur`, `partial_pixelate`, `pixelate`, `collage`, `animate`
- **Decorative**: `border`, `shadow`, `rounded_corners`, `circle`, `polaroid`, `vignette`, `torn_edges`
- **Face operations**: `detect_faces`, `blur_faces`, `pixelate_faces`
- **Intelligence (AI/ML)**: `tags`, `sfw`, `caption`, `ocr`, `copyright`, `doc_detection`, `image_sentiment`, `text_sentiment`
- **Document**: `pdfinfo`, `pdfconvert`
- **Video**: `video_convert` (use `filestack_convert_video` tool for proper async handling in v1.3.0)
- **Capture**: `urlscreenshot`
- **Archive**: `zip`
- **Code minification**: `minify_js`, `minify_css`
- **Format conversion**: `output` (formal entry with full param surface)
- **Storage/delivery**: `store`, `cache`, `fallback`, `security`

Every entry now has a `category` field, and params include `values` enums where applicable. This is a pure data update — no API changes, no new tools. Existing transforms keep the same name/param contract.

## 1.2.3

Domain-correctness pass — fixes 9 issues where the plugin's behavior or documentation diverged from the actual Filestack platform. Verified against the SDKs (filestack-js, filestack-python), the server-side policy decoder (`filestack-api/filepicker/fppolicy.py`), and the official docs (`docs/content/security/policies.md`).

**Critical (signed URLs previously broken)**:

- **Keep base64 padding on policy strings.** Filestack's server uses `base64.urlsafe_b64decode` which strictly requires `len % 4 == 0`. The plugin's `.replace(/=+$/, '')` produced unpaddable strings that the server rejected with `"policy was not properly url-safe base64 encoded"` for any policy whose JSON length wasn't a multiple of 3 bytes (i.e. most policies). All signed URLs are now valid.
- **Use canonical path-based signed URL format.** Old form: `cdn.filestackcontent.com/<handle>?apikey=...&policy=...&signature=...`. New form (matches `filestack-python`, `filestack-js`, official docs): `cdn.filestackcontent.com/security=policy:<policy>,signature:<signature>/<handle>`. The new form is chainable with transforms and doesn't require the unnecessary `apikey` query parameter.

**Policy correctness**:

- Drop deprecated `'revoke'` from the policy `call` enum (server alias for `'remove'`, not in the official filestack-js schema).
- Add the `url` policy field — restricts `writeUrl`/`store` to a specific source URL or regex (was previously unreachable).
- Add `'middle'` to the resize `align` values in the transforms manifest.

**Skill content corrections** (factual errors verified against `filestack-api`, `filepicker-webhooks`, `filestack-webhook-consumer`, public docs):

- `filestack-error-diagnosis`: Processing/CDN error format is `{"error": "..."}` — no top-level `result` key.
- `filestack-error-diagnosis`: Filestack does **not** emit `Retry-After` headers. Use `Filestack-Limit` / `Filestack-Remaining` / `Filestack-Reset` (unix timestamp). Upload edge may return `503` on rate-limit, not 429.
- `filestack-webhook-setup`: Removed the bogus `POST api.filestackapi.com/webhooks/<app_id>` curl example — that endpoint is admin-only and not publicly accessible. Webhook registration is done through the Developer Portal UI at <https://dev.filestack.com/>.
- `filestack-webhook-setup`: Note discrepancy between public docs (3 attempts at 5min/30min/12hr) and production retry schedule (5 attempts at 10s/60s/5min/15min/1hr).
- `filestack-sdk-integration`: Added missing `picasa` (legacy) and `clouddrive` (Amazon Cloud Drive) to the documented picker `fromSources` values.

## 1.2.2

- **Security: patch 14 dependency vulnerabilities** (1 critical + 4 high + 9 moderate). Resolves `handlebars` RCE, `fast-uri` ReDoS, `fast-xml-builder`, `file-type`, `follow-redirects`, and others — all transitive deps of the MCP server's npm packages. Run via `npm audit fix` (non-breaking).
- **Build: add missing `esbuild` devDependency** — `npm run bundle` previously failed with `esbuild: command not found` on clean installs.
- **Build: rebuild `mcp/dist/bundle.js`** against patched dependencies.
- Verified end-to-end: all 38 unit tests pass, MCP `initialize` + `tools/list` handshake returns all 10 tools.

## 1.2.1

- **Cleanup release** — internal-only changes, no functional differences
- Remove redundant `"skills": "./skills/"` entry from `plugin.json` (default auto-discovery path)
- Drop non-standard `version`/`license` fields from individual SKILL.md frontmatter (license lives in plugin.json)
- Delete duplicate `PLUGIN_DESCRIPTION.md` (content already in README.md)
- Add language identifiers to fenced code blocks in `/filestack-transform` command

## 1.2.0

- **Fix MCP server registration** — `.mcp.json` now uses the required `mcpServers` wrapper, restoring the 10 Filestack tools that previously failed to register
- **Bundled MCP server** — ships `mcp/dist/bundle.js` so the plugin works without `npm install`
- **Portable paths** — MCP server path uses `${CLAUDE_PLUGIN_ROOT}` for install-location independence
- **SDK skill: stop hardcoding the demo key into generated user code** — scaffolds now emit `import.meta.env.VITE_FILESTACK_API_KEY ?? '<demo>'` (or framework equivalent) so users can swap in their own key via env var without code changes
- **`/filestack-transform` command** — removed restrictive empty `allowed-tools` constraint

## 1.1.0

- **Cursor support** — plugin now works with both Claude Code and Cursor via dual-platform manifests
- **Demo API key fallback** — works out of the box without configuration using the built-in demo key
- **SDK skill improvements** — scaffolds in current directory, uses demo key, auto-runs dev server

## 1.0.0

Initial release.

- 10 MCP tools: file operations (upload, retrieve, delete, store_url), transforms (transform_url, transform_apply, list_transforms), security (generate_policy, sign_policy, generate_signed_url)
- 3 auto-triggered skills: sdk-integration, webhook-setup, error-diagnosis
- 1 slash command: /filestack-transform
- GitHub Actions CI with npm publish on tag
