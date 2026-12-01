# CircleCI MCP bridge for ChatGPT

This is a **public, unauthenticated, read-only** remote MCP endpoint for inspecting CircleCI runs of this repository. No email, password, OAuth consent, or Supabase login is required to call the MCP tools.

## Important security boundary

Anyone who obtains the MCP endpoint can inspect the exposed CircleCI pipeline, workflow, job, and artifact metadata for this repository. Do not treat the endpoint URL as a secret. The bridge never returns the CircleCI credential and exposes no write, rerun, cancel, approval, or modification operations. If public visibility of CI metadata is not acceptable, restore authentication before sharing the endpoint.

## Architecture

- MCP endpoint: `https://civil-circleci-bridge.vercel.app/api/mcp`
- Transport: stateless JSON-RPC over HTTPS POST
- Hosting: Vercel Node.js Functions
- CircleCI API: v2, authenticated server-side with a CircleCI OAuth token explicitly granted the **Read** scope
- Repository scope in bridge code: `gh/kalaghkocholo/-Civil-Engineering-Solver`
- MCP client authentication: **None**
- CircleCI OAuth helper session signing: `MCP_ACCESS_TOKEN`; it is used only by the separate CircleCI token-issuance helper, not by ChatGPT MCP requests

## Exposed read-only MCP tools

1. `circleci_recent_pipelines` — recent pipeline list for `main` or another branch
2. `circleci_pipeline_details` — pipeline state and commit metadata
3. `circleci_pipeline_workflows` — workflow state and timestamps
4. `circleci_workflow_jobs` — job list and statuses
5. `circleci_job_details` — detailed job steps and errors
6. `circleci_job_artifacts` — artifact URLs and metadata, including numerical evidence files when uploaded

The bridge only issues CircleCI API GET requests. The CircleCI Read token is broader than this single-repository bridge: CircleCI defines Read as read-only access to all resources the authorizing user can read. The source code hard-limits which project slug the MCP tools query, but the token's underlying CircleCI scope is not project-specific.

## Configure server credentials

All secrets are entered directly in Vercel. Never send them in a ChatGPT conversation, put them in GitHub, or include them in a URL.

### 1. Keep the CircleCI OAuth helper secret

In Vercel → Project → Settings → Environment Variables, keep a **Production** variable:

| Name | Purpose |
|---|---|
| `MCP_ACCESS_TOKEN` | High-entropy random secret (at least 32 characters) used only to sign the CircleCI OAuth helper's short-lived state cookie |

Mark it sensitive/encrypted. It is not a CircleCI credential and is not used to authenticate ChatGPT MCP requests.

### 2. Register the CircleCI OAuth client once

After the latest deployment is Ready, open:

`https://civil-circleci-bridge.vercel.app/api/circleci-oauth?action=register`

The page registers a CircleCI OAuth client using Dynamic Client Registration (DCR), without a client secret. Copy the displayed `client_id` and add it in Vercel as a Production environment variable:

`CIRCLECI_OAUTH_CLIENT_ID`

Do this once only. CircleCI creates a new client for every registration request; do not revisit the registration URL after saving the ID.

Redeploy the Vercel project after adding the variable.

### 3. Authorize CircleCI with Read scope

Open this URL in Safari:

`https://civil-circleci-bridge.vercel.app/api/circleci-oauth?action=start`

1. Tap **Continue to CircleCI authorization**.
2. Sign in to CircleCI if requested.
3. Choose **Read** only on the consent screen. Do not choose Write or Admin.
4. If CircleCI lists SSO-protected organizations, authorize the organization that owns this Civil repository.
5. Tap Allow.

CircleCI's DCR flow requires a loopback redirect URI. This bridge uses `http://127.0.0.1:19876/callback`. On an iPhone, Safari may show that it cannot open the local page because no local callback listener is running. This is expected for the fallback flow:

- Keep the original bridge tab open.
- After CircleCI redirects, copy the complete URL from Safari's address bar. It should begin with `http://127.0.0.1:19876/callback?` and contain `code` and `state` parameters.
- Return to the original bridge tab, paste the complete URL into the callback field, and submit it.
- The bridge validates the signed short-lived session and exact OAuth `state`, then exchanges the one-time authorization code using the PKCE verifier.

The session expires after 10 minutes. If it expires or the state does not match, restart from the `action=start` URL. Never submit a callback URL from a different browser session.

### 4. Store the issued CircleCI token

After a successful exchange, the page displays the access token once. Copy it immediately and add it in Vercel as a **sensitive Production** environment variable:

`CIRCLECI_TOKEN`

Then redeploy. The bridge sends this credential to CircleCI using the standard `Circle-Token` header. The token is not stored in the repository or by the OAuth helper.

## Add it to ChatGPT

The MCP endpoint is:

`https://civil-circleci-bridge.vercel.app/api/mcp`

In ChatGPT's custom MCP connector settings:

1. Add the endpoint above.
2. Choose **No authentication**.
3. Save/connect the server.
4. Confirm that the six read-only CircleCI tools appear.
5. Test `circleci_recent_pipelines` with branch `main`.

Do not choose OAuth or enter a password. The ChatGPT connector only needs the public MCP endpoint. If the ChatGPT client you are using does not offer a **No authentication** option, use the ChatGPT web custom-connector settings supported by your workspace.

## Security and operational notes

- The endpoint is intentionally public and unauthenticated.
- The CircleCI token is stored only as a sensitive Vercel environment variable and is never returned by MCP tools.
- Only HTTP GET requests are made to CircleCI by the MCP bridge.
- No tools for triggering, rerunning, cancelling, approving, or modifying pipelines are exposed.
- The project slug is fixed in source; callers cannot select another CircleCI project through the MCP tools.
- The bridge does not expose CircleCI account identity or credentials.
- If the CircleCI token is exposed, revoke it at CircleCI and replace the Vercel environment variable.
- Vercel Hobby limits, CircleCI API limits, and CircleCI plan credits still apply. This bridge does not change CircleCI billing or restore GitHub Actions runner access.

## Smoke-test checklist

- [ ] Vercel Production deployment is Ready.
- [ ] `MCP_ACCESS_TOKEN` is set in Production for the CircleCI OAuth helper only.
- [ ] `CIRCLECI_OAUTH_CLIENT_ID` is registered once and set in Production.
- [ ] CircleCI authorization was completed with **Read** scope only.
- [ ] The issued `CIRCLECI_TOKEN` is set as a sensitive Production variable.
- [ ] An unauthenticated MCP `initialize` request succeeds.
- [ ] An unauthenticated `tools/list` request returns six tools without OAuth security schemes.
- [ ] An unauthenticated `tools/call` for `circleci_recent_pipelines` returns the latest `main` pipeline.
- [ ] A failed job can be inspected with `circleci_job_details` and its artifacts listed with `circleci_job_artifacts`.
