# CircleCI MCP bridge for ChatGPT

This is a read-only remote MCP endpoint for inspecting CircleCI runs of this repository. It does not execute, rerun, cancel, approve, or modify jobs.

## Architecture

- MCP endpoint: `/api/mcp` (stateless JSON-RPC over HTTPS POST)
- CircleCI OAuth helper: `/api/circleci-oauth` (authorization-code flow with PKCE and DCR)
- Hosting: Vercel Node.js Functions
- CircleCI API: v2, authenticated with a CircleCI OAuth token explicitly granted the **Read** scope
- Repository scope in the bridge code: `gh/kalaghkocholo/-Civil-Engineering-Solver`
- MCP client authentication: Supabase OAuth 2.1 access tokens, validated against the dedicated Civil auth project and restricted to one allow-listed email
- CircleCI OAuth helper session signing: `MCP_ACCESS_TOKEN`; it is not sent by ChatGPT and is not the CircleCI token

## Exposed read-only MCP tools

1. `circleci_account` — verify the CircleCI credential without returning it
2. `circleci_recent_pipelines` — recent pipeline list for `main` or another branch
3. `circleci_pipeline_details` — pipeline state and commit metadata
4. `circleci_pipeline_workflows` — workflow state and timestamps
5. `circleci_workflow_jobs` — job list and statuses
6. `circleci_job_details` — detailed job steps and errors
7. `circleci_job_artifacts` — artifact URLs and metadata, including numerical evidence files when uploaded

The bridge only issues CircleCI API GET requests. The OAuth Read token itself is broader than this single-repository bridge: CircleCI defines Read as read-only access to all resources the authorizing user can read. The source code hard-limits which project slug the MCP tools query, but the token's underlying CircleCI scope is not project-specific.

## Deployment

The repository is a Vite application with Vercel Node.js functions under `api/`. Link this GitHub repository to a Vercel project with the production branch set to `main`. The project can use the Vercel Hobby plan; do not enable paid features, paid usage, or auto-refill for this bridge.

The Vercel project uses `npx vite build` for its static app bundle and deploys the `/api` functions. This intentionally does not run the repository TypeScript check: the current `main` branch has unrelated existing Q8/test TypeScript errors. Those checks must continue to run and be fixed through CircleCI; a successful Vercel deployment is not evidence that the FEM code or CI suite passes.

## Configure the credentials

All secrets are entered directly in Vercel. Never send them in a ChatGPT conversation, put them in GitHub, or include them in a URL.

### 1. Keep the CircleCI OAuth helper secret

In Vercel → Project → Settings → Environment Variables, create a **Production** variable:

| Name | Value |
|---|---|
| `MCP_ACCESS_TOKEN` | A high-entropy random secret of at least 32 characters (prefer 32 random bytes from a password manager) |

Mark it sensitive/encrypted. This secret signs the short-lived CircleCI OAuth helper state. It does not authenticate ChatGPT MCP requests. It is not a CircleCI credential.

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

Then redeploy. The bridge sends this credential to CircleCI using the standard `Authorization: Bearer` header. The token is not stored in the repository or by the OAuth helper.

### 5. Configure incoming ChatGPT OAuth

A separate Supabase project was created for Civil OAuth:

- Project: `civil-circleci-oauth`
- Project ref: `oiufdwhoudfwnnpszecp`
- Region: `eu-central-1` (Frankfurt)
- Project URL: `https://oiufdwhoudfwnnpszecp.supabase.co`
- Plan: Free

Vercel Production variables `SUPABASE_AUTH_URL` and `SUPABASE_AUTH_PUBLISHABLE_KEY` are already configured. The publishable key is public; do not create or expose a Supabase service-role key.

In Supabase Dashboard for this project:

1. Open **Authentication → OAuth Server** and enable OAuth 2.1.
2. Enable Dynamic Client Registration so ChatGPT can register its public OAuth client.
3. Set the authorization path to `/api/oauth-consent`.
4. Under **Authentication → URL Configuration**, set Site URL to `https://civil-circleci-bridge.vercel.app`.
5. Under **Authentication → Users**, create one user for the Civil operator with a verified email and password. Do not enable public self-signup for this dedicated project.

The consent page is served by `https://civil-circleci-bridge.vercel.app/api/oauth-consent`. It authenticates the operator, displays the requesting OAuth client and scopes, and requires explicit approval or denial.

Add the same operator email as a Production environment variable in Vercel:

`CIVIL_MCP_ALLOWED_EMAIL`

This is a strict single-account allow-list. The MCP API validates each bearer token by calling the Supabase Auth user endpoint and rejects any user whose email does not match. Never put a service-role key in Vercel or GitHub for this bridge.

The MCP protected-resource metadata is published at:

`https://civil-circleci-bridge.vercel.app/.well-known/oauth-protected-resource/api/mcp`

The authorization server discovery endpoint is provided by Supabase at:

`https://oiufdwhoudfwnnpszecp.supabase.co/.well-known/oauth-authorization-server/auth/v1`

Supabase OAuth supports authorization code + PKCE and a refresh-token grant. OpenAI's current ChatGPT setup guidance requires refresh-token support and asks providers to advertise `offline_access` or an equivalent capability. Supabase's documented scopes do not include a literal `offline_access` scope; its refresh-token grant is the provider's refresh mechanism. Verify the discovery metadata and ChatGPT's actual OAuth handshake before treating the connection as complete. Do not add a fake `offline_access` scope to metadata.

### 6. Token lifetime and rotation

CircleCI OAuth tokens expire after 90 days and do not include refresh tokens. Before expiry, repeat the authorization flow using the same `CIRCLECI_OAUTH_CLIENT_ID` and user pairing. CircleCI atomically revokes the previous token and issues a new one. Replace the Vercel `CIRCLECI_TOKEN` value with the newly issued token and redeploy. Tokens can also be revoked from CircleCI Personal API Tokens settings.

## Add it to ChatGPT

The MCP endpoint is:

`https://civil-circleci-bridge.vercel.app/api/mcp`

Do **not** enter `MCP_ACCESS_TOKEN` as ChatGPT authentication. That secret is used only to sign the CircleCI OAuth helper's short-lived session cookie. ChatGPT authenticates end users through the separate Supabase OAuth 2.1 flow.

In an eligible ChatGPT web workspace, add a custom MCP server using the HTTPS endpoint and select OAuth when prompted. Scan the tools; initialization and tool discovery are intentionally available before login. When the first CircleCI tool is invoked, ChatGPT should open the Supabase sign-in/consent flow. After approval, test `circleci_account`, then `circleci_recent_pipelines`.

OpenAI's current help documentation says custom MCP connections are configured on ChatGPT web and are not supported in the ChatGPT iOS app. Availability and available permissions also depend on plan and workspace policy. Do not assume the native iOS app can add this server.

## Security and operational notes

- MCP initialization and tool discovery are available before login. Every CircleCI tool declares an OAuth 2.0 security scheme; actual `tools/call` requests require a valid Supabase OAuth bearer token for the single allow-listed Civil operator. Missing/invalid credentials return an MCP tool error with `_meta["mcp/www_authenticate"]` so ChatGPT can launch OAuth linking.
- The CircleCI OAuth token is stored only as a Vercel environment variable and is never returned by MCP tools.
- CircleCI's separate OAuth helper uses PKCE S256, a cryptographically random state value, a signed HttpOnly/Secure/SameSite cookie, a 10-minute session lifetime, and exact callback validation.
- ChatGPT incoming OAuth is handled by Supabase Auth (authorization code + PKCE, refresh-token grant) with an explicit consent page.
- The OAuth helper displays the exchanged token once so the owner can store it in Vercel. It does not persist the token.
- The DCR-issued token is Read-scoped but covers all resources the authorizing CircleCI user can read; it is not a project-scoped token.
- Only HTTP GET requests are made to CircleCI by the MCP bridge.
- No tools for triggering, rerunning, cancelling, approving, or modifying pipelines are exposed.
- The project slug is fixed in source; callers cannot select another CircleCI project through the MCP tools.
- If a token is exposed, revoke it at CircleCI and replace the Vercel environment variable.
- Vercel Hobby limits, CircleCI API limits, and CircleCI plan credits still apply. This bridge does not change CircleCI billing or restore GitHub Actions runner access.

## Smoke-test checklist

- [ ] Vercel deployment is Ready after the OAuth helper change.
- [ ] `MCP_ACCESS_TOKEN` is set in Production for the CircleCI OAuth helper only.
- [ ] Supabase OAuth 2.1 server and Dynamic Client Registration are enabled.
- [ ] Supabase Site URL and authorization path are configured.
- [ ] One operator user is created in Supabase; public signup is disabled.
- [ ] `CIVIL_MCP_ALLOWED_EMAIL` matches that operator in Vercel Production.
- [ ] Supabase OAuth discovery and refresh-token behavior are verified.
- [ ] `CIRCLECI_OAUTH_CLIENT_ID` is registered once and set in Production.
- [ ] OAuth consent was completed with **Read** scope only.
- [ ] The issued `CIRCLECI_TOKEN` is set as a sensitive Production variable.
- [ ] A redeployment after the environment-variable changes is Ready.
- [ ] An unauthenticated MCP `initialize` request succeeds.
- [ ] An unauthenticated `tools/list` request returns seven tools, each declaring OAuth security schemes.
- [ ] An unauthenticated `tools/call` returns an MCP error containing `_meta["mcp/www_authenticate"]`.
- [ ] ChatGPT MCP connection discovers the seven tools in an eligible web workspace and prompts for OAuth when a protected tool is called.
- [ ] `circleci_account` succeeds.
- [ ] `circleci_recent_pipelines` returns the latest `main` pipeline.
- [ ] A failed job can be inspected with `circleci_job_details` and its artifacts listed with `circleci_job_artifacts`.
