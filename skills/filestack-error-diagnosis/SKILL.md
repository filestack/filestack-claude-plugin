---
name: filestack-error-diagnosis
description: >
  Use when user encounters Filestack API errors. Activates on:
  domain tokens (filestackapi.com, filestackcontent.com, process.filestackapi.com),
  error shapes ({'result': 'error', 'error':, {'error':, result: null in Filestack context),
  HTTP 400/401/403/404/429 from Filestack endpoints, "Application blocked",
  "security required for tasks", "You don't have permission to perform this task",
  or when user pastes a Filestack API error message.
---

# Filestack Error Diagnosis

## Start here

In Claude Code, run **`filestack_check_setup`** first. It reports whether an API key is configured and valid, whether the app is **blocked**, and whether an app secret is configured. Most first-run failures show up there.

Without the plugin's tools, the same check is:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://upload.filestackapi.com/prefetch \
  -H 'Content-Type: application/json' -d '{"apikey":"<API_KEY>"}'
# 200 = key works · 404 = unknown key · 429 = app blocked · 403 = blocked or domain whitelist
```

## Error Response Shape

Filestack APIs return errors in two formats:

**v1 API format** (`www.filestackapi.com/api/...`):
```json
{ "result": "error", "error": { "code": 403, "msg": "Policy required" } }
```

**Processing/CDN format** (`process.filestackapi.com`, `cdn.filestackcontent.com`):
```json
{ "error": "Unsupported conversion" }
```

(`v1` API includes a top-level `result` field; the processing/CDN edge does not — just `error` with a string or object.)

## HTTP Error Code Reference

| Code | Message (typical) | Cause | Fix |
| --- | --- | --- | --- |
| 400 | "This action has been secured by the developer of this app… Proper credentials not provided" | App security is on and the request had no policy | Send a signed policy (see `filestack-security`) |
| 401 | Unauthorized | A wrong app secret in an `Authorization` header (rare) | Check the app secret |
| 403 | "Application blocked" | The app is blocked: free-plan limit reached or unpaid invoice | Log in at https://dev.filestack.com/ to upgrade or pay; retrying won't help |
| 403 | "You don't have permission to perform this task: X" | The app's plan doesn't include that feature (AI tasks, workflows, enhance, video, document conversion…) | Add the feature or add-on to the plan in the Developer Portal |
| 403 | "security required for tasks: …" | AI tasks and `run_workflow` always need a signed policy, even with security off | Sign a policy (`read`+`convert`, or `convert`+`runWorkflow`) with the app secret; see `filestack-security` |
| 403 | "invalid policy" / "…does not allow…" | Policy expired, wrong signature, or missing `call` | See Security Policy Errors below |
| 403 | "forbidden" (uploads) | The app's domain whitelist is on and this origin isn't listed | List every origin (including `http://localhost:<port>`) or turn the whitelist off |
| 403 | "Invalid Application" (`/api/store`) | Wrong API key | Run `filestack_check_setup`; copy the key again |
| 404 | "application not found" / "cannot find application" | Wrong API key | Run `filestack_check_setup`; copy the key again from the Developer Portal |
| 404 | Not Found (file) | Handle doesn't exist or was deleted | Verify the handle |
| 429 | "Your app is currently blocked…" / "application … is unavailable" | The app is **blocked** (free-plan limit or unpaid invoice), not rate limiting | Upgrade or pay at https://dev.filestack.com/; retrying won't help |
| 429 | Too many requests (delete only) | More than 1,500 deletes per 5 minutes per key | Back off until the `Filestack-Reset` time |
| 500/502/503 | Server error | Transient Filestack service issue | Retry with backoff; check status.filestack.com |

## Security Policy Errors

Remember: AI tasks, workflows and deletes **always** need a signed policy; everything else only when the app's security is on.

1. **Expired policy** — `expiry` (unix seconds) is in the past
   ```python
   import time
   policy = { "expiry": int(time.time()) + 3600, "call": ["read"] }  # 1 hour from now
   ```

2. **Wrong signature** — signed with a different secret, or the policy changed after signing.
   Re-generate both together. Encode the policy as URL-safe base64 with padding (`+`→`-`, `/`→`_`).

3. **Missing `call`** — the policy doesn't include the operation:
   `pick`/`store` upload · `read` view · `stat` metadata · `convert` transforms · `read`+`convert` AI tasks ·
   `convert`+`runWorkflow` workflows · `remove` delete

4. **Domain whitelist** — optional and **off by default**. When it's on, only listed origins can upload;
   add every origin you use (including `http://localhost:<port>`) in the Developer Portal → Security.

## Transformation Errors

| Error | Cause | Fix |
| --- | --- | --- |
| "Unsupported input format" | Input file format not supported by the transform | Check Filestack docs for supported input formats per transform |
| "Output size limit exceeded" | Result would be larger than the app's output limit | Reduce target dimensions or use progressive encoding |
| "Processing timeout" | Transform took too long (usually video) | Use `video_convert` (async) and poll or use the `fp.video_converse` webhook |
| "invalid parameter X for Y task" / "invalid value" | Wrong parameter name or value | Check URL syntax: `param:value`; arrays as `[a,b]`; values containing `/` or `,` in double quotes |
| "task not found" | A `/` inside a value split the URL | Quote the value, e.g. `store=path:"/uploads/"` |

## Diagnosis Checklist

Run through this in order:

1. **Setup OK?** — `filestack_check_setup` (or the `prefetch` call above): key valid, app not blocked.
2. **Feature on the plan?** — a 403 "You don't have permission to perform this task" means the plan lacks it.
3. **Policy needed?** — always for AI tasks, workflows and delete; otherwise only when app security is on.
4. **Policy valid?** — decode the base64 policy: `expiry` in the future, `call` covers the operation, `handle`/`path` match.
5. **Handle exists?** — retrieve its metadata; 404 means it's gone.
6. **Domain whitelist?** — if on, the request's origin must be listed.
7. **Transform params valid?** — open the CDN URL in a browser; the error is usually self-describing.
8. **Bulk deletes?** — only deletes are rate-limited (429 with `Filestack-Limit`, `Filestack-Remaining`, `Filestack-Reset` headers; there is no `Retry-After`).
