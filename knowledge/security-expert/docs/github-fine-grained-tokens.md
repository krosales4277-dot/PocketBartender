# GitHub fine-grained personal access tokens (notes)

Sources (read 2026-11-28): https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens · permission lines on https://docs.github.com/en/rest/repos/contents and https://docs.github.com/en/rest/git/refs

* "Each token is limited to access resources owned by a single user or organization." "Each token can be further limited to only access specific repositories." "Each token is granted specific, fine-grained permissions."
* Repository access: choose **Only select repositories** → PocketBartender. "Tokens always include read-only access to all public repositories on GitHub."
* Permissions: "choose the minimal permissions necessary." `write` includes `read`. We need **Contents: Read and write** only. Contents/refs endpoints touching `.github/workflows/` additionally require **Workflows (write)**, which we deliberately don't grant.
* Expiration: default 30 days; "Infinite lifetimes are allowed but may be blocked by a maximum lifetime policy." We use 30–90 days and rotate.
* Org policy: tokens for an org may be `pending` until an admin approves; until then they only read public resources.
* Limitations: can't contribute to repos where you're only an outside collaborator; can't span multiple organisations; no Packages, Checks API, or user-owned Projects.
* "Treat your access tokens like passwords." Store only in Netlify env (`GITHUB_TOKEN`, Functions scope, secret).
