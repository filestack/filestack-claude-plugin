---
name: filestack-intelligence
description: >
  Use when the user wants to analyze a file's content with AI/ML — content tagging, NSFW
  detection, OCR, image captioning, copyright check, document detection, or sentiment.
  Activates on: image tagging, NSFW/SFW classification, content moderation, OCR text
  extraction, image caption generation, "what's in this image", document scan/detection,
  sentiment analysis, AWS Rekognition, Google Cloud Vision, content classification,
  AI moderation pipeline, image analysis, or tokens like `filestack_analyze`, `/tags/`,
  `/sfw/`, `/caption/`, `/ocr/`, `/doc_detection/`.
---

# Filestack Intelligence

Filestack exposes AI/ML capabilities as **CDN tasks** that take a file handle (or, for `text_sentiment`, text) and return JSON. They are backed by AWS Rekognition and Comprehend, Google Cloud Vision, Azure AI Vision, PicScout (copyright) and Filestack's own models.

**Two requirements apply to every task, on every app:**

1. **A signed security policy, always**, with calls `read` and `convert`, signed with the app secret. This applies even when the app's security is turned off. Without it, Filestack answers 403 "security required for tasks".
2. **The task must be included in the app's plan** (AI add-ons). Otherwise Filestack answers 403 "You don't have permission to perform this task".

## Inside Claude Code

Use the `filestack_analyze` tool: one tool, one `task` parameter. It signs the policy automatically once the app secret is configured. Add the secret with `/plugin configure filestack-claude-plugin@filestack-plugin`, as its second, optional field. Example tool call: `filestack_analyze { task: "sfw", handleOrText: "<HANDLE>" }`.

## Tasks and their results

The tool returns the JSON below, wrapped as `{ result: <JSON>, error: null }`.

| Task | Input | Response JSON | Use case |
|---|---|---|---|
| `tags` | image handle | `{ "tags": { "auto": { "cat": 99, … } } }`, with scores 0–100 | Auto-tagging for search and discovery |
| `sfw` | image handle | `{ "sfw": true }` (true = safe) | Moderating user uploads |
| `caption` | image handle | `{ "caption": "a cat sitting on a sofa" }` | Alt text, accessibility |
| `ocr` | image / PDF handle | `{ "text": "…", "document": { "text_areas": [{ "bounding_box", "text", "lines": [{ "words": […] }] }] }, "text_area_percentage": 23.4 }` | Receipts, invoices, signage |
| `copyright` | image handle | `{ "copyright": true, "licenses": [{ "imageDetails": { "licensingInfo": [{ "name", "purchaseUrl", … }] } }] }` | Stock-photo / IP checks before publishing |
| `doc_detection` | photo of a document | with `coords:true`: `{ "coords": { "x", "y", "width", "height" } }` | Find the document in a phone photo |
| `image_sentiment` | image with faces | `{ "emotions": { "HAPPY": 99.7, "CALM": 0.2, … } }`, 0–100 per emotion; `{ "emotions": {} }` if no face is found | Mood in user photos |
| `text_sentiment` | text (no handle) | `{ "emotions": { "Positive": 0.99, "Negative": 0.0, "Neutral": 0.01, "Mixed": 0.0 } }`, scores 0–1 | Reviews, comments |

Notes:

- **`doc_detection`**
  - The plugin tool defaults to `coords:true`. With `coords:false` Filestack returns the cropped document **image** instead of JSON.
  - It returns one bounding box. There is no `detected` flag: when no document is found, the box covers the whole image.
- **`text_sentiment`** has no single label. Take the highest score, e.g. `Object.entries(emotions).sort((a, b) => b[1] - a[1])[0][0]`.
- **Video intelligence** (`video_sfw`, `video_tagging`) is not a direct task. Run it through a Workflow (`filestack_run_workflow`).

## Choosing the right task

- **Moderation pipeline:** `sfw` first. If `sfw` is false, reject the file. If it is true but `tags` contain words like "weapon", flag it for review.
- **Alt text:** `caption`.
- **Search / categorization:** `tags`. Filter at a score of about 60–70.
- **Compliance:** `copyright` before showing uploads publicly.
- **Document scanner:** `doc_detection` to find the page, then `ocr` for the text.
- **Reviews / comments:** `text_sentiment`.

## In your app: call AI tasks from your server

The policy must be signed with the app secret, so these calls belong on your **server**, never in browser code. The examples below use the `makeSecurity` helper from the `filestack-security` skill.

```js
// server: GET /api/moderate/:handle → { ok, reasons }
app.get('/api/moderate/:handle', requireLogin, async (req, res) => {
  const { handle } = req.params;
  const { policy, signature } = makeSecurity({ expiry: inMinutes(5), call: ['read', 'convert'], handle });
  const cdn = `https://cdn.filestackcontent.com/security=policy:${policy},signature:${signature}`;
  const get = (task) => fetch(`${cdn}/${task}/${handle}`).then((r) => r.json());

  const { sfw } = await get('sfw');
  if (!sfw) return res.json({ ok: false, reasons: ['nsfw'] });

  const { tags } = await get('tags');
  const flagged = ['weapon', 'violence', 'drug'].filter((word) =>
    Object.keys(tags.auto).some((tag) => tag.toLowerCase().includes(word)));
  res.json({ ok: flagged.length === 0, reasons: flagged });
});
```

For the other tasks, use the same pattern with a different task segment:

- **Caption:** `${cdn}/caption/${handle}` gives `caption`.
- **OCR:** `${cdn}/ocr/${handle}` gives `text` and `document.text_areas`.
- **Document detection:** `${cdn}/doc_detection=coords:true/${handle}` gives `coords`.
- **Copyright:** `${cdn}/copyright/${handle}` gives `copyright` and `licenses`.
- **Text sentiment:** has no handle; scope the policy without `handle`:

  ```js
  const { policy, signature } = makeSecurity({ expiry: inMinutes(5), call: ['read', 'convert'] });
  const url = `https://cdn.filestackcontent.com/security=policy:${policy},signature:${signature}` +
    `/text_sentiment=text:"${encodeURIComponent(review)}"`;
  const { emotions } = await fetch(url).then((r) => r.json());
  ```

## Important notes

1. **The policy is always required** (calls `read` + `convert`), whatever the app's security setting. See `filestack-security`.
2. **`tags` scores are 0–100**, not 0–1. **`sfw` is a boolean**: Filestack does the thresholding.
3. **`text_sentiment` takes text, not a handle.** Pass it in `handleOrText`, optionally with `options.language`.
4. **Results are cached by the CDN**, so repeating the same request for the same file is fast.
5. **Plan features:** each AI task must be enabled on the app's plan. A 403 "You don't have permission to perform this task" means it isn't.
