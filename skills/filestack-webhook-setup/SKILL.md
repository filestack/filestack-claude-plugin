---
name: filestack-webhook-setup
description: >
  Use when user is setting up Filestack webhook endpoints. Activates on:
  FS-Signature, FS-Timestamp, fp.upload, fp.converse, fp.delete,
  fp.overwrite, fp.video_converse, fp.scan, fp.export, fs.workflow, filestack_webhook,
  webhook_url, or when user asks about Filestack event notifications.
---

# Filestack Webhook Setup

## Webhook Event Types

| Event | When it fires |
| --- | --- |
| `fp.upload` | File successfully uploaded and stored |
| `fp.converse` | Image conversion completed |
| `fp.delete` | File deleted |
| `fp.overwrite` | File overwritten |
| `fp.video_converse` | Video conversion completed |
| `fp.scan` | Antivirus scan completed |
| `fp.export` | File exported to cloud storage |
| `fs.workflow` | Workflow pipeline completed |

## Register a Webhook URL

Webhook registration is done through the **Filestack Developer Portal** UI — there is no public REST endpoint for creating webhooks. Walk the user through:

1. Sign in at <https://dev.filestack.com/>
2. Open the app whose events you want to receive
3. Navigate to **Webhooks** in the left nav
4. Click **Add Webhook**, paste the receiver URL (`https://yourdomain.com/filestack-webhook`)
5. Select the events to subscribe to (e.g. `fp.upload`, `fp.video_converse`)
6. **Copy the generated webhook secret** — it appears only once, you'll need it for signature verification (see below)

If the user asks for an API-based registration flow, explain that this isn't currently exposed publicly — they have to use the portal. (There is an internal admin endpoint but it is gated by admin auth and not customer-accessible.)

## Webhook Payload Shape

```json
{
  "id": 30813791,
  "action": "fp.upload",
  "timestamp": 1710000000,
  "text": {
    "container": "filestack-uploads",
    "url": "https://cdn.filestackcontent.com/abc123XYZ",
    "filename": "image.jpg",
    "client": "Computer",
    "key": "abc123XYZ",
    "type": "image/jpeg",
    "status": "Stored",
    "size": 102400
  }
}
```

## Signature Verification

Filestack signs webhooks with HMAC-SHA256 using a **per-webhook secret** (created in the
Developer Portal when configuring the webhook — this is NOT the app secret). The signature covers
`"{timestamp}.{body}"` — the `FS-Timestamp` header value, a dot, and the raw request body.

**Headers sent by Filestack:**

- `FS-Signature` — HMAC-SHA256 hex digest
- `FS-Timestamp` — Unix timestamp (string) used in signing

**Node.js (Express)**

```typescript
import express from 'express';
import { createHmac, timingSafeEqual } from 'crypto';

const app = express();

function processEvent(event: unknown): void {
  // your logic: look up event.text.handle / event.text.jobid, update your database, …
}

// express.raw() keeps the exact bytes Filestack sent: the signature covers them.
app.post('/filestack-webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.get('FS-Signature') ?? '';
  const timestamp = req.get('FS-Timestamp') ?? '';
  if (!Buffer.isBuffer(req.body) || !signature || !timestamp) {
    res.status(400).send('Bad request');
    return;
  }

  // Filestack signs "{timestamp}.{raw body}" with the webhook's secret.
  const expected = createHmac('sha256', process.env.FILESTACK_WEBHOOK_SECRET!)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), req.body]))
    .digest('hex');
  const valid = signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid) {
    res.status(401).send('Invalid signature');
    return;
  }

  // Acknowledge first, then process: slow handlers cause retries.
  res.status(200).send('ok');
  const event = JSON.parse(req.body.toString('utf8'));
  setImmediate(() => processEvent(event));
});
```

**Python (Flask)**

```python
import hmac, hashlib, os, threading
from flask import request, jsonify

def verify_signature(raw_body: bytes, timestamp: str, signature: str) -> bool:
    # Filestack signs "{timestamp}.{body}"
    sign_payload = f"{timestamp}.{raw_body.decode('latin-1')}"
    expected = hmac.new(
        os.environ['FILESTACK_WEBHOOK_SECRET'].encode('latin-1'),
        sign_payload.encode('latin-1'),
        hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature)

@app.route('/filestack-webhook', methods=['POST'])
def webhook():
    sig = request.headers.get('FS-Signature', '')
    ts = request.headers.get('FS-Timestamp', '')
    if not verify_signature(request.get_data(), ts, sig):
        return jsonify({'error': 'invalid signature'}), 401

    # Acknowledge immediately before any slow processing
    threading.Thread(target=process_event, args=(request.json,)).start()
    return jsonify({'status': 'ok'}), 200
```

**Go**

```go
import (
    "crypto/hmac"
    "crypto/sha256"
    "encoding/hex"
    "fmt"
)

// webhookSecret is the per-webhook secret from the Developer Portal, NOT the app secret.
func verifySignature(body []byte, timestamp, signature, webhookSecret string) bool {
    // Filestack signs "{timestamp}.{body}"
    signPayload := fmt.Sprintf("%s.%s", timestamp, string(body))
    mac := hmac.New(sha256.New, []byte(webhookSecret))
    mac.Write([]byte(signPayload))
    expected := hex.EncodeToString(mac.Sum(nil))
    return hmac.Equal([]byte(expected), []byte(signature))
}
```

## Critical Patterns

**Return 200 immediately, then process async.**
Filestack's webhook consumer has a configurable timeout (default ~30s). If your handler times out,
Filestack retries — leading to duplicate processing. Always acknowledge (200/201/204) before doing any slow work.

**Handlers must be idempotent.**
Filestack retries failed deliveries up to 5 times with backoffs `[10s, 60s, 5min, 15min, 1hr]` (per the production webhook consumer's `RESEND_TIMEOUTS`). Note: the public docs sometimes quote a different cadence (3 attempts at 5min/30min/12hr) — the production schedule is the one above. Success codes are 200, 201, 204. Use the `id` field from the payload as an idempotency key.

**Use the raw body for signature verification.**
JSON parsers may reformat the body, invalidating the signature. Verify against the exact bytes
(`express.raw()` in Express, `request.get_data()` in Flask), then parse.

**A failing receiver gets the webhook turned off.**
When nearly all deliveries to a webhook fail for about an hour (for example a receiver that answers
401 because of a signature bug), Filestack disables the webhook automatically. After fixing the
receiver, open the webhook in the Developer Portal and save it again to turn it back on; deliveries
resume only after that.
