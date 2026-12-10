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
2. **Use the demo API key as a fallback, not a hardcoded value** — generate code that reads the key from an env var with the demo key as fallback, e.g. `const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY ?? 'APQLlwqrRScGxhw78gs9Wz'` (or the framework equivalent — see snippets below). This way the app runs immediately AND the user can switch to their own key by setting an env var, without editing source. Never use `'YOUR_API_KEY'` as a placeholder — it forces the user to do a manual find-and-replace before they can test. Add a comment: `// Demo key — set <ENV_VAR_NAME> to use your own Filestack account`. **Do not commit the demo key as a hardcoded literal** — it is a shared key, abuse via committed code is attributed to Filestack's demo account.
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

// Demo key — set VITE_FILESTACK_API_KEY to use your own Filestack account.
// Do NOT replace this with a hardcoded literal; the demo key is shared.
const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY ?? 'APQLlwqrRScGxhw78gs9Wz';
const client = filestack.init(API_KEY);
```

**Via CDN loader (no bundler — env vars not available at runtime)**

```html
<script src="https://static.filestackapi.com/filestack-js/4.x.x/filestack.min.js"></script>
<script>
  // No bundler = no env vars. Replace this with your own key from https://dev.filestack.com/
  // The demo key below is for quick prototyping only — do not ship to production.
  const API_KEY = 'APQLlwqrRScGxhw78gs9Wz';
  const client = filestack.init(API_KEY);
</script>
```

`4.x.x` always serves the newest 4.x release. To pin an exact build for production, replace it with a version such as `4.3.9`.

**Python**

```python
import os
from filestack import Client

# Demo key — set FILESTACK_API_KEY to use your own Filestack account.
# Do NOT replace this with a hardcoded literal; the demo key is shared.
API_KEY = os.environ.get('FILESTACK_API_KEY', 'APQLlwqrRScGxhw78gs9Wz')
client = Client(API_KEY)
```

## File Upload

```js
// Direct upload (returns a promise). Browser: a File or Blob. Node.js: a file path or Buffer.
const result = await client.upload('/path/to/file.jpg');
// result: { handle, url, filename, size, mimetype }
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

1. **Wrong API key scope** — if you see 403 errors, verify your API key in the Filestack dashboard
   has the necessary permissions for the operations you're calling.

2. **Missing CORS whitelist** — go to Filestack dashboard → your app → Security → add your
   domain to the allowed origins list. Without this, picker won't open from localhost or
   production domains.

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

// Demo key — set VITE_FILESTACK_API_KEY (Vite) or REACT_APP_FILESTACK_API_KEY (CRA) for your own account.
const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY ?? 'APQLlwqrRScGxhw78gs9Wz';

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

// Demo key — set VITE_FILESTACK_API_KEY (Vite) or REACT_APP_FILESTACK_API_KEY (CRA) for your own account.
const API_KEY = import.meta.env.VITE_FILESTACK_API_KEY ?? 'APQLlwqrRScGxhw78gs9Wz';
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

// Demo key — set NEXT_PUBLIC_FILESTACK_API_KEY to use your own Filestack account.
const API_KEY = process.env.NEXT_PUBLIC_FILESTACK_API_KEY ?? 'APQLlwqrRScGxhw78gs9Wz';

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

const API_KEY = process.env.FILESTACK_API_KEY || 'APQLlwqrRScGxhw78gs9Wz'; // Demo fallback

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
