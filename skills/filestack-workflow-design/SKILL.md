---
name: filestack-workflow-design
description: >
  Use when the user wants to design, run, or troubleshoot a Filestack Workflow — a
  multi-step file processing pipeline. Activates on: workflow design, multi-step processing,
  conditional file processing, automated pipelines, virus scanning workflow, video intelligence
  pipelines, async file processing, `runWorkflow` policy call, `run_workflow` task,
  `filestack_run_workflow`, `fs.workflow` webhook event, `wf.json`, workflow UUID,
  Filestack Workflows UI / Developer Portal Workflows.
---

# Filestack Workflows

Workflows are Filestack's primary asynchronous processing story — multi-step pipelines that run on every file upload (or on demand) and emit `fs.workflow` webhook events when complete.

Use this skill when the user wants to:

- Run a series of operations on each upload (resize → SFW check → store)
- Branch processing based on file type, MIME, intelligence result
- Use virus detection, video intelligence, or document workflows (these are workflow-only — not available as direct CDN tasks)
- Trigger an existing workflow from code

## When to choose a Workflow vs direct tasks

**Use direct CDN tasks** (`filestack_transform_url`, `filestack_transform_apply`, `filestack_analyze`) when:

- The operation is synchronous and returns a transformed file or JSON
- One or two transforms in a chain
- The result is fetched on demand (CDN-cached)

**Use a Workflow** when:

- ≥3 steps with conditional branches
- Background processing — caller doesn't wait
- One of these workflow-only tasks is needed:
  - `virus_detection`
  - `video_sfw`, `video_tagging` (video intelligence)
  - `phishing_detection`
- Multiple outputs need to be stored to different locations
- Caller wants webhook-driven completion via `fs.workflow` event

## Designing a Workflow

Workflows are designed in the **Filestack Developer Portal** (<https://dev.filestack.com/> → Workflows). They cannot be designed via API — only invoked via API once created.

A workflow has:

- **Tasks**: nodes that perform an action (transform, intelligence, store, webhook, etc.)
- **Conditions**: branches based on the previous task's output (e.g. `sfw == true`)
- **A trigger**: either explicit (via `filestack_run_workflow` or picker `storeTo.workflows`), or implicit (on upload)

### Walk the user through the Portal flow

1. Sign in at <https://dev.filestack.com/>
2. Open the target app → **Workflows** in left nav
3. Click **Create Workflow**
4. Drag tasks from the left panel onto the canvas. Tasks include:
   - **Transformation**: resize, crop, output, watermark, etc.
   - **Intelligence**: sfw, tags, caption, ocr, virus_detection, doc_detection, image_sentiment
   - **Storage**: store (S3/GCS/Azure/Rackspace)
   - **Webhook**: POST result to a customer URL
   - **Conditional**: branch on previous task output
5. Connect tasks with edges (right-handle → left-handle)
6. Save — the workflow gets a UUID
7. Copy the UUID into your application code or use it with `filestack_run_workflow`

## Common workflow patterns

### 1. Moderation pipeline

```
Upload → sfw → (if sfw=true) → tags → store to public bucket
                          ↓
                       (if sfw=false) → webhook to alert team → store to quarantine bucket
```

### 2. Document processing

```
Upload (PDF/image) → doc_detection → (if detected) → ocr → store text alongside file
                                ↓
                              (else) → webhook "manual review needed"
```

### 3. Video upload + intelligence

```
Upload (video) → virus_detection → video_convert (preset: h264, or hls.variant.playlist for streaming) → video_tagging → store outputs to S3
```

### 4. Virus scan gate

```
Upload → virus_detection → (if clean) → store to user bucket
                       ↓
                     (if infected) → webhook "infected upload from user X" → discard
```

## Invoking a Workflow

`run_workflow` **always** needs a signed policy with calls `convert` and `runWorkflow`, even when the app's security is off. The workflow feature must also be included in the app's plan.

**Inside Claude Code:** use `filestack_run_workflow { handleOrUrl, workflowId }`. It signs the policy automatically once the app secret is configured (`/plugin configure filestack-claude-plugin@filestack-plugin`).

**In your app:** run it from your **server**, because the app secret signs the policy. This example uses `makeSecurity` from the `filestack-security` skill:

```js
// server: POST /api/process/:handle → { jobid, status, … }
app.post('/api/process/:handle', requireLogin, async (req, res) => {
  const { handle } = req.params;
  const { policy, signature } = makeSecurity({ expiry: inMinutes(5), call: ['convert', 'runWorkflow'], handle });
  const url = `https://cdn.filestackcontent.com/security=policy:${policy},signature:${signature}` +
    `/run_workflow=id:${process.env.FILESTACK_WORKFLOW_ID}/${handle}`;
  res.json(await fetch(url).then((r) => r.json()));
});
```

The response contains a `jobid`. The `fs.workflow` webhook below carries the same `jobid` when the run finishes.

## Receiving Workflow completion (webhooks)

Configure a webhook in the Developer Portal subscribed to `fs.workflow` events. Verify the `FS-Signature` header in your receiver; the code is in the `filestack-webhook-setup` skill. Payload shape:

```json
{
  "id": 12345,
  "action": "fs.workflow",
  "timestamp": 1710000000,
  "text": {
    "workflow": "67d273c3-249c-4192-b228-9c3e1d003963",
    "jobid": "job-uuid",
    "status": "Finished",
    "sources": ["abc123XYZ"],
    "results": {
      "store_1": { "url": "https://cdn.filestackcontent.com/<HANDLE>", "mimetype": "image/jpeg" },
      "store_2": { "url": "https://cdn.filestackcontent.com/<HANDLE>", "mimetype": "image/jpeg" }
    }
  }
}
```

The `results` object is keyed by the **task name** as set in the workflow designer (rename your store tasks to something meaningful like `store_public` / `store_quarantine`). Each result has a `url`. The stored file's handle is the last path segment of that URL. Match the run to your request with `text.jobid`.

## Triggering on upload

To run a workflow on every upload, pass the workflow ID(s) to the picker's `storeTo.workflows` option:

```ts
const picker = client.picker({
  storeTo: {
    location: 's3',
    workflows: ['67d273c3-249c-4192-b228-9c3e1d003963'],
  },
});
```

This emits a workflow job for each completed upload — fire-and-forget.

## Troubleshooting

- **Workflow returns 403 "security required for tasks"**: every `run_workflow` call needs a signed policy with both `convert` and `runWorkflow`, even when app security is off.
- **Workflow returns 403 "You don't have permission to perform this task"**: workflows aren't included in the app's plan.
- **Workflow stuck in pending**: check the workflow logs in the Developer Portal → Workflows → click the job. Most often a downstream task (storage, webhook) is misconfigured.
- **Webhook never fires**: confirm the webhook is subscribed to `fs.workflow` (not `fp.upload`). The two are separate event types.
- **Conditional branch never taken**: condition comparisons are strict (e.g. `sfw == true` vs `sfw == "true"`); check the upstream task's actual output type in the workflow logs.
