---
name: filestack-sdk-integration
description: >
  Use when the user is working with Filestack SDK or API. Activates on:
  import tokens (filestack-js, filestack-react, filestack-loader, loadModule, from filestack import, filestack.Client),
  usage tokens (FilestackClient, client.upload(, client.picker(, new Picker(, PickerOptions,
  PickerOverlay, PickerInline, PickerDropPane, FilestackProvider),
  config tokens (acceptedFileTypes, fromSources, storeTo),
  or when user asks how to add file upload to their app using Filestack.
---

# Filestack SDK Integration

## Agent Behavior

When the user asks you to create a new app or page that uses Filestack:

1. **Scaffold in the current directory** — do NOT create a new subdirectory. Use `npm create vite@latest . -- --template react` (note the `.`) or write files directly into the working directory. If the directory is not empty, ask first.
2. **Use the user's own API key (there is no demo key).** Run `filestack_check_setup` first.
   - **No key configured:** walk the user through it. Sign up free at https://dev.filestack.com/signup/free/ and copy the API key from the Developer Portal. Then run `/plugin configure filestack-claude-plugin@filestack-plugin`, paste the key, and restart Claude Code.
   - **The app itself:** `filestack_check_setup` returns the configured key as `apiKey`. Write it to the project's env file: `.env` with `VITE_FILESTACK_API_KEY` (Vite), `.env.local` with `NEXT_PUBLIC_FILESTACK_API_KEY` (Next.js), or `FILESTACK_API_KEY` for server code. Make sure that file is in `.gitignore`. Don't ask the user to paste the key again.
   - **Key versus secret:** the API key is public by design and ships in browser code. The **app secret** is not public: it only ever goes in server-side env, never under a `VITE_`/`NEXT_PUBLIC_` name. See `filestack-security`.
   - **No fallback key:** generated code reads the env var and fails with a clear message when it is missing.
3. **Install dependencies and start the dev server** — after generating the code, run `npm install` and `npm run dev` so the user can see the result immediately. Do not tell the user to run these commands manually.
4. **Default to filestack-js 4.x, which loads Picker 4** — install `filestack-js@^4` (or load the `4.x.x` CDN build) in new code, and use `filestack-react@7` for React 18.3+.

When the project already uses Filestack (an edit, a new feature or a bug fix):

- **Keep its major version unless the user agrees to upgrade.** If the project depends on `filestack-js@3`, on filestack-react 6 or earlier (which pulls in filestack-js 3), or loads a 3.x CDN build (`3.x.x` or a pinned `3.y.z`), keep it on 3.x and ask before upgrading. If the user agrees, follow the upgrade steps in [Staying on filestack-js 3.x](#staying-on-filestack-js-3x): remove `googleAppOrigin` and `transformations.crop.autoCropArea`, and if the app sets `disableTransformer: true` (or turns off crop, circle and rotate) and relies on `onUploadDone`, add `uploadInBackground: false`.
- **Never upgrade React to fit filestack-react 7.** filestack-react 7 needs React 18.3+ or 19. On an older React, use the "React without filestack-react" pattern under [Framework Patterns](#framework-patterns) with `filestack-js@^4`. Don't upgrade React or force peer dependencies.

## Initialization

**JavaScript / TypeScript (Vite, Webpack, modern bundler)**

```bash
npm install filestack-js@^4
```

```js
import * as filestack from 'filestack-js';

// Your Filestack API key, from .env (VITE_FILESTACK_API_KEY=...).
const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY;
if (!API_KEY) throw new Error('Set VITE_FILESTACK_API_KEY in .env to your Filestack API key');
const client = filestack.init(API_KEY);
```

**Via CDN loader (no bundler — env vars not available at runtime)**

```html
<script src="https://static.filestackapi.com/filestack-js/4.x.x/filestack.min.js"></script>
<script>
  // No bundler = no env vars. Claude writes the user's own API key here: API keys are
  // public by design (never put the app secret in a page).
  const API_KEY = 'YOUR_FILESTACK_API_KEY';
  const client = filestack.init(API_KEY);
</script>
```

`4.x.x` always serves the newest 4.x release. To pin an exact build for production, replace it with a version such as `4.3.9`.

**Python**

```python
import os
from filestack import Client

API_KEY = os.environ['FILESTACK_API_KEY']  # set in the server's .env / environment
client = Client(API_KEY)
```

## File Upload

```js
// Direct upload (returns a promise). Browser: a File or Blob. Node.js: a file path or Buffer.
const result = await client.upload('/path/to/file.jpg');
// result: { handle, url, filename, size, mimetype }
```

When an upload fails, `client.upload()` rejects with the file object (`status: "Failed"`), not an
`Error`: there is no message on it. The reason (HTTP code and API error) is emitted on the client:

```js
client.on('upload.error', (err) => {
  console.error('Upload failed:', err.details?.code, err.details?.data?.error ?? err.message);
});
try {
  await client.upload(file);
} catch (fileObject) {
  // fileObject.status === 'Failed'; the reason was logged by the 'upload.error' handler above
}
```

## Picker Widget

filestack-js 4.x loads Picker 4. New in Picker 4: folder upload (local folders, and cloud folders together with their subfolders), a compact mini uploader, pause and resume for uploads in progress, a refreshed UI, and Google's own pickers for Google Drive and Google Photos.

```js
const picker = client.picker({
  // Accept specific file types
  accept: ['image/*', 'application/pdf'],
  maxFiles: 5,
  maxSize: 10 * 1024 * 1024, // 10 MB

  // Cloud sources (uses filestack-dialog OAuth)
  // fromSources values: local_file_system, url, imagesearch, webcam, video, audio, googledrive, googlephotos, dropbox, box, onedrive, onedriveforbusiness, gmail, github, facebook, unsplash, tint, customsource
  // Legacy, avoid in new code: picasa, clouddrive, instagram
  fromSources: ['local_file_system', 'googledrive', 'dropbox', 'url'],

  // Where to store uploaded files
  storeTo: {
    location: 's3',
    path: '/uploads/',
    access: 'public',
  },

  onUploadDone: (result) => {
    console.log(result.filesUploaded); // Array of FileResult objects
  },
});
picker.open();
```

The upstream services behind the legacy sources have been retired. Values that are not in the lists above (for example `evernote` or `flickr`) are not picker sources: the SDK removes them with only a console warning, so the source never appears.

The picker opens as a modal by default. To embed it in the page, set `displayMode: 'inline'` and `container: '<element id>'`. For a drag-and-drop target, set `displayMode: 'dropPane'`.

## Picker 4.x options

`miniUploader`, `multipleFileUpload` and `disableDirectoryUpload` are new in Picker 4. `uploadInBackground` and `googleDriveAppID` also exist in the 3.x picker.

| Option | Default | What it does |
|---|---|---|
| `miniUploader` | `false` | Shows a compact uploader (file list with progress) instead of the full picker. The overlay stays open after the upload. |
| `multipleFileUpload` | `false` | Lets the mini uploader select more than one file. |
| `disableDirectoryUpload` | `false` | Hides the "Select Folders To Upload" button. Files from an uploaded folder keep their relative path as their filename, for example `Root/Nested/file.txt`. |
| `uploadInBackground` | `true` | Starts uploading as soon as files are selected. Takes effect only when `disableTransformer: true` is set, or crop, circle and rotate are all turned off. Otherwise files upload when the user clicks Upload. |
| `googleDriveAppID` | Filestack's project | The Google Cloud project number used by the Google Drive picker. Leave it unset unless you use your own Google app. |

**`onUploadDone` with background uploads:** if you set `disableTransformer: true` (or turn off crop, circle and rotate) and your code relies on `onUploadDone`, also set `uploadInBackground: false`. With background uploads on, files can finish uploading before the user clicks Upload. The button then turns into Done, which clears the list, and `onUploadDone` never fires. `onFileUploadFinished` still fires for each file. The 3.x picker doesn't have this problem, so check for it when you upgrade a 3.x app.

```js
client.picker({
  disableTransformer: true,
  uploadInBackground: false, // keeps onUploadDone reliable when the transformer is off
  onUploadDone: (res) => save(res.filesUploaded),
}).open();
```

## Removed in 4.x

filestack-js 4.x rejects these two 3.x options with `Invalid picker params`. Remove them when upgrading:

- `googleAppOrigin` — no replacement is needed.
- `transformations.crop.autoCropArea` — use `transformations.crop.aspectRatio` to constrain the crop instead.

Every other `PickerOptions` field has the same name in 3.x and 4.x, but one behaviour changed: see "`onUploadDone` with background uploads" under [Picker 4.x options](#picker-4x-options).

## Apps with security turned on

When the app's security is on (or the app runs AI analysis, workflows or deletes, which always need it), the browser needs a policy signed on your server: `filestack.init(API_KEY, { security: { policy, signature } })`, refreshed with `client.setSecurity(...)`, or `clientOptions={{ security }}` on filestack-react components. The server endpoint and examples are in the `filestack-security` skill.

## Upload Response Shape

```typescript
interface FileResult {
  handle: string;       // Unique file identifier (use this for transforms, CDN URLs)
  url: string;          // https://cdn.filestackcontent.com/<handle>
  filename: string;
  size: number;         // bytes
  mimetype: string;     // e.g. "image/jpeg"
  source: string;       // "local_file_system" | "googledrive" | etc.
}
```

## Common Mistakes

1. **403 / 404 / 429 errors** — run `filestack_check_setup` first. 429 or "Application blocked"
   means the app reached its free-plan limit or has an unpaid invoice; 403 "You don't have permission
   to perform this task" means the plan lacks that feature. See `filestack-error-diagnosis`.

2. **Domain whitelist** — the whitelist is optional and off by default: the picker works from any
   origin without it. If you turn it on (Developer Portal → Security), list every origin you use,
   including `http://localhost:<port>`; unlisted origins get 403 "forbidden".

3. **Transform chain ordering** — transforms are applied left-to-right in the CDN URL.
   Put `resize` before `output` (format conversion), not after.

4. **Not awaiting upload** — `client.upload()` returns a Promise. Always `await` it or
   use `.then()`.

5. **Unknown `fromSources` values** — a value that isn't a picker source is dropped with only
   a console warning, so a typo silently hides that source. Use the values listed under
   [Picker Widget](#picker-widget).

## Framework Patterns

**React (filestack-react 7, recommended)**

```bash
npm install filestack-react@7 filestack-js@^4
```

filestack-react 7 needs React 18.3+ or 19. It lists filestack-js 4 as a peer dependency, so install both packages.

```jsx
import { useState } from 'react';
import { PickerOverlay } from 'filestack-react';

// Your Filestack API key, from .env (VITE_FILESTACK_API_KEY=...).
const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY;
if (!API_KEY) throw new Error('Set VITE_FILESTACK_API_KEY in .env to your Filestack API key');

export function FileUploader({ onUpload }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button onClick={() => setOpen(true)}>Upload file</button>
      {open && (
        <PickerOverlay
          apikey={API_KEY}
          pickerOptions={{ accept: ['image/*'], maxFiles: 5, onClose: () => setOpen(false) }}
          onUploadDone={(res) => {
            onUpload(res.filesUploaded);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
```

- `PickerInline` (renders inside the page) and `PickerDropPane` (drag-and-drop target) take the same props as `PickerOverlay`. `FilestackProvider apikey={...}` sets shared props once for every picker below it.
- Put callbacks that read React state or props in the top-level `onUploadDone` / `onError` props: callbacks inside `pickerOptions` are captured when the picker first initializes.

**React without filestack-react**

```jsx
import * as filestack from 'filestack-js';

// Your Filestack API key, from .env (VITE_FILESTACK_API_KEY=...).
const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY;
if (!API_KEY) throw new Error('Set VITE_FILESTACK_API_KEY in .env to your Filestack API key');
const client = filestack.init(API_KEY);

export function FileUploader({ onUpload }) {
  const openPicker = () => {
    client.picker({
      onUploadDone: (res) => onUpload(res.filesUploaded),
    }).open();
  };

  return <button onClick={openPicker}>Upload file</button>;
}
```

**Next.js (App Router, picker page)**

```tsx
// app/upload/page.tsx
'use client'; // needed because this page passes callbacks to the picker

import { PickerInline } from 'filestack-react';

// Your Filestack API key, from .env.local (NEXT_PUBLIC_FILESTACK_API_KEY=...).
const API_KEY = process.env.NEXT_PUBLIC_FILESTACK_API_KEY;
if (!API_KEY) throw new Error('Set NEXT_PUBLIC_FILESTACK_API_KEY in .env.local to your Filestack API key');

export default function UploadPage() {
  return <PickerInline apikey={API_KEY} onUploadDone={(res) => console.log(res.filesUploaded)} />;
}
```

**Next.js / Node.js (server-side upload)**

```bash
npm install filestack-js@^4 tslib
```

In Node.js, filestack-js needs `tslib` installed next to it (the SDK uses it at runtime but doesn't declare it) and Node.js 20.19+ or 22.12+ (one of its dependencies is ESM-only).

```typescript
// app/api/store-url/route.ts
import { init } from 'filestack-js';

const API_KEY = process.env.FILESTACK_API_KEY; // server-side env (.env.local)
if (!API_KEY) throw new Error('Set FILESTACK_API_KEY in .env.local to your Filestack API key');

export async function POST(req: Request) {
  const { url } = await req.json();
  const client = init(API_KEY);
  // URL-based store (no file data needed server-side)
  const result = await client.storeURL(url);
  return Response.json(result);
}
```

## Staying on filestack-js 3.x

filestack-js 3.x loads the previous picker (the 1.x line). Keep it only for an existing project that already depends on it:

```bash
npm install filestack-js@^3
```

```html
<script src="https://static.filestackapi.com/filestack-js/3.x.x/filestack.min.js"></script>
```

filestack-react 6 and earlier depend on filestack-js ^3; filestack-react 7 needs filestack-js 4 and React 18.3+.

To upgrade a 3.x project (only when the user agrees):

1. Change the version: `filestack-js@^4`, or `filestack-react@7` plus `filestack-js@^4` on React 18.3+.
2. Remove the options listed under [Removed in 4.x](#removed-in-4x).
3. If the app sets `disableTransformer: true` (or turns off crop, circle and rotate) and relies on `onUploadDone`, add `uploadInBackground: false`.
