# GitHub REST: repository contents

Source: https://docs.github.com/en/rest/repos/contents (API version 2026-03-10, read 2026-11-28).

Headers: `Accept: application/vnd.github+json`, `Authorization: Bearer <token>`, `X-GitHub-Api-Version: 2026-03-10`.

## Get repository content
`GET /repos/{owner}/{repo}/contents/{path}?ref=main` → `content` (base64), `encoding`, `sha` (blob SHA). Size rules: ≤ 1 MB all features; 1–100 MB only `raw` or `object` media types (with `object`, `content` is empty); > 100 MB not supported. Fine-grained permission: Contents (read).

## Create or update file contents
`PUT /repos/{owner}/{repo}/contents/{path}` with `message` (required), `content` (base64, required), `sha` ("Required if you are updating a file"), `branch`, `committer`, `author`. Permission: **Contents (write)**; files under `.github/workflows/` additionally need **Workflows (write)**.
"If you use this endpoint and the 'Delete a file' endpoint in parallel, the concurrent requests will conflict and you will receive errors. You must use these endpoints serially instead."

Docs example:
```bash
curl -L -X PUT -H "Accept: application/vnd.github+json" -H "Authorization: Bearer <YOUR-TOKEN>" \
  -H "X-GitHub-Api-Version: 2026-03-10" https://api.github.com/repos/OWNER/REPO/contents/PATH \
  -d '{"message":"my commit message","committer":{"name":"Monalisa Octocat","email":"octocat@github.com"},"content":"bXkgbmV3IGZpbGUgY29udGVudHM="}'
```
