---
name: filestack-security
description: >
  Use when the user needs Filestack security: security policies, signatures, the app secret,
  signed URLs, protecting uploads or files, turning on app security, or errors like
  "security required for tasks", "Proper credentials not provided", "invalid policy".
  Also use whenever the user's app runs AI analysis (tags, sfw, caption, ocr, copyright,
  sentiment, doc_detection), runs workflows or deletes files, because those always need a
  signed policy. Activates on tokens like policy, signature, FILESTACK_APP_SECRET,
  filestack.init(apikey, { security }), setSecurity, clientOptions, security=policy:.
---

# Filestack Security

Filestack checks permissions with a **policy**: a small JSON document listing what is allowed (which calls, which file, until when). The policy is **signed** with the app secret (HMAC-SHA256). The app secret never leaves your server. Only the policy and its signature travel with requests.

## When a signed policy is needed

| Operation | Needs a signed policy? |
|---|---|
| Upload / picker, transformations, CDN delivery, metadata | Only when the app's security is turned on |
| AI tasks (`tags`, `sfw`, `caption`, `ocr`, `copyright`, `image_sentiment`, `doc_detection`, `text_sentiment`) | **Always**, on every app |
| Running a workflow (`run_workflow`) | **Always** |
| Deleting a file | **Always** |

So any app that uses AI analysis, workflows or deletes needs the app secret on a server, even if security is off.

## The one rule: the app secret stays on the server

- **Never** put the app secret in browser or mobile code, in `VITE_`, `NEXT_PUBLIC_` or `REACT_APP_` environment variables (those are bundled into the browser), or in git.
- Keep it in server-side environment variables only, for example `FILESTACK_APP_SECRET` in the server's `.env`, with `.env` in `.gitignore`.
- The **API key** is public by design and is fine in browser code.

## Inside Claude Code (the plugin's tools)

- Add the app secret once by running `/plugin configure filestack-claude-plugin@filestack-plugin`. The app secret is the optional second field, and it is stored securely. The plugin's tools then sign their requests automatically: AI analysis, workflows, delete, and every call on a security-enabled app.
- For a one-off signed link, use `filestack_generate_signed_url`, or pass `signed: true` to `filestack_transform_url`, `filestack_convert_document`, `filestack_zip_files` or `filestack_screenshot_url`.
- These tools sign only while Claude is working. A deployed app must sign on its own server (below).

## Turning security on

In the Filestack Developer Portal (dev.filestack.com), open the app's **Security** settings, turn security on, and copy the **App Secret**. Once it is on, *every* upload, transformation and delivery request needs a valid policy. Deploy the server endpoint below **before** turning it on, or the app stops working.

## Policy fields and calls

```json
{ "expiry": 1767225600, "call": ["pick", "store"], "path": "/uploads/.*", "maxSize": 10485760 }
```

- `expiry` (required): a Unix timestamp in seconds. Keep it short (5–60 minutes).
- `call`: the allowed operations, from the table below.
- `handle`: restrict the policy to one file.
- `path` / `container`: restrict where uploads may be stored.
- `url`: restrict which source URLs may be stored.
- `minSize` / `maxSize`: limit upload size in bytes.

| Operation | `call` values |
|---|---|
| Upload, picker | `pick`, `store` |
| View or download a file | `read` |
| File metadata | `stat` |
| Transformations, conversions, video | `convert` (implies `read`) |
| AI tasks | `read`, `convert` |
| Run a workflow | `convert`, `runWorkflow` |
| Delete | `remove` |
| Overwrite | `write`, `writeUrl` |

## Server: sign policies (Node.js / Express)

```js
// server/filestack-security.js
import { createHmac } from 'crypto';

// URL-safe base64 WITH padding: the encoding every Filestack endpoint accepts.
const toUrlSafeBase64 = (text) =>
  Buffer.from(text).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

export function makeSecurity(policy, appSecret = process.env.FILESTACK_APP_SECRET) {
  const encoded = toUrlSafeBase64(JSON.stringify(policy));
  const signature = createHmac('sha256', appSecret).update(encoded).digest('hex');
  return { policy: encoded, signature };
}

export const inMinutes = (m) => Math.floor(Date.now() / 1000) + m * 60;
```

```js
// An endpoint the browser calls before opening the picker.
// Protect it with your own login check: anyone who can call it can upload.
app.get('/api/filestack-security', requireLogin, (req, res) => {
  const expiry = inMinutes(15);
  res.json({ ...makeSecurity({ expiry, call: ['pick', 'store', 'read', 'convert'] }), expiry });
});
```

## Server: sign policies (Python)

```python
import os, time
from filestack import Client, Security

def make_security(calls, handle=None, minutes=15):
    policy = {'expiry': int(time.time()) + minutes * 60, 'call': calls}
    if handle:
        policy['handle'] = handle
    return Security(policy=policy, secret=os.environ['FILESTACK_APP_SECRET'])

sec = make_security(['pick', 'store', 'read', 'convert'])
payload = {'policy': sec.policy_b64, 'signature': sec.signature}   # send to the browser

client = Client(os.environ['FILESTACK_API_KEY'], security=sec)     # server-side SDK calls
```

## Browser: use the policy

**filestack-js**

```js
const sec = await fetch('/api/filestack-security').then((r) => r.json());
const client = filestack.init(import.meta.env.VITE_FILESTACK_API_KEY, {
  security: { policy: sec.policy, signature: sec.signature },
});
client.picker({ onUploadDone: (res) => console.log(res.filesUploaded) }).open();

// Refresh before the policy expires (here every 10 minutes for a 15-minute policy).
setInterval(async () => {
  const next = await fetch('/api/filestack-security').then((r) => r.json());
  client.setSecurity({ policy: next.policy, signature: next.signature });
}, 10 * 60 * 1000);
```

**filestack-react 7**

```jsx
const [security, setSecurity] = useState(null);
useEffect(() => {
  fetch('/api/filestack-security').then((r) => r.json())
    .then(({ policy, signature }) => setSecurity({ policy, signature }));
}, []);

return security && (
  <PickerOverlay
    apikey={import.meta.env.VITE_FILESTACK_API_KEY}
    clientOptions={{ security }}
    onUploadDone={(res) => console.log(res.filesUploaded)}
  />
);
```

## Signed delivery and transformation URLs

The security segment comes first:

```
https://cdn.filestackcontent.com/security=policy:<POLICY>,signature:<SIGNATURE>/resize=width:300/<HANDLE>
```

Build these on the server with `call: ['read', 'convert']` (or just `['read']` for plain delivery), scoped to the `handle`. For an external source URL, put the API key first: `https://cdn.filestackcontent.com/<APIKEY>/security=…/<task>/<URL>`.

## AI analysis, workflows and delete from your app

These always need a signed policy, so call them from your **server**:

```js
// GET /api/moderate/:handle → { sfw: true | false }
app.get('/api/moderate/:handle', requireLogin, async (req, res) => {
  const { handle } = req.params;
  const { policy, signature } = makeSecurity({ expiry: inMinutes(5), call: ['read', 'convert'], handle });
  const base = `https://cdn.filestackcontent.com/security=policy:${policy},signature:${signature}`;
  const result = await fetch(`${base}/sfw/${handle}`).then((r) => r.json());
  res.json(result);
});
```

- **Other AI tasks:** replace `sfw` with `tags`, `caption`, `ocr`, `copyright`, `image_sentiment` or `doc_detection=coords:true`. The response shapes are in the `filestack-intelligence` skill.
- **Workflow:** use `call: ['convert', 'runWorkflow']` and request `${base}/run_workflow=id:<WORKFLOW_ID>/${handle}`.
- **Delete:** use `call: ['remove']` with the `handle`, then

  ```js
  await fetch(`https://www.filestackapi.com/api/file/${handle}?key=${process.env.FILESTACK_API_KEY}` +
    `&policy=${encodeURIComponent(policy)}&signature=${signature}`, { method: 'DELETE' });
  ```

The AI tasks and workflows must also be included in the app's plan. Otherwise Filestack answers 403 "You don't have permission to perform this task". See `filestack-error-diagnosis`.
