# CircleCI MCP bridge for ChatGPT

This is a small, read-only remote MCP endpoint for inspecting CircleCI runs of this repository. It does not replace CircleCI and it does not execute, rerun, cancel, or modify jobs.

## Architecture

- Vercel Node.js Function: `/api/mcp`
- MCP transport: stateless JSON-RPC over HTTPS POST
- CircleCI API: v2, using the CircleCI personal API token stored only in Vercel environment variables
- Repository scope: hard-limited in code to `gh/kalaghkocholo/-Civil-Engineering-Solver`
- MCP client authentication: HTTP Bearer token stored separately from the CircleCI token

## Exposed read-only tools

1. `circleci_account` — verify the CircleCI credential without returning it
2. `circleci_recent_pipelines` — recent pipeline list for `main` or another branch
3. `circleci_pipeline_details` — pipeline state and commit metadata
4. `circleci_pipeline_workflows` — workflow state and timestamps
5. `circleci_workflow_jobs` — job list and statuses
6. `circleci_job_details` — detailed job steps and errors
7. `circleci_job_artifacts` — artifact URLs and metadata, including numerical evidence files when uploaded

## Deployment

The repository is a Vite application with a Vercel Node.js function under `api/`. Link this GitHub repository to a Vercel project with the production branch set to `main`. The project can use the Vercel Hobby plan; do not enable paid features, paid usage, or auto-refill for this bridge.

The Vercel project uses `npx vite build` for its static app bundle and deploys the `/api` function. This intentionally does not run the repository TypeScript check: the current `main` branch has unrelated existing Q8/test TypeScript errors. Those checks must continue to run and be fixed through CircleCI; a successful Vercel deployment is not evidence that the FEM code or CI suite passes.

After the first deployment, set the following **Production-only** environment variables in Vercel → Project → Settings → Environment Variables:

| Name | Value |
|---|---|
| `CIRCLECI_TOKEN` | A CircleCI personal API token (manually created personal tokens currently grant full read/write API permissions; this bridge itself only sends GET requests, but the token would have broader power if stolen) |
| `MCP_ACCESS_TOKEN` | A separate high-entropy secret chosen by the owner (at least 32 random bytes) |

Mark both variables as sensitive/encrypted where available. Do not put either token in GitHub, source files, a URL, a screenshot, or a ChatGPT message. Never reuse the CircleCI token as the MCP access token. Redeploy after setting the variables.

The endpoint is:

`https://<your-vercel-project-domain>/api/mcp`

A request must include:

`Authorization: Bearer <MCP_ACCESS_TOKEN>`

The bridge then uses `CIRCLECI_TOKEN` internally with CircleCI's `Circle-Token` header. The CircleCI token is never returned by any MCP tool. CircleCI documents an OAuth 2.0 Dynamic Client Registration flow that can issue a user-selected Read-scoped token; adopting that flow would be preferable to a manually created full-access personal token and is a security-hardening follow-up.

## Add it to ChatGPT

Use ChatGPT on the web, not the iOS app:

1. Open ChatGPT's Plugins / Apps area and choose **Add custom MCP server** (the exact UI can vary by rollout).
2. Enter the HTTPS endpoint above.
3. Choose Bearer/API-key authentication and provide the value of `MCP_ACCESS_TOKEN`.
4. Scan the tools and verify that only the seven read-only CircleCI tools appear.
5. Test with `circleci_account`, then `circleci_recent_pipelines`.

Availability depends on the ChatGPT plan and workspace policy. OpenAI's current help article says custom MCP connections are available on ChatGPT web; Business and Enterprise/Edu have full MCP support, while Pro supports read/fetch access. The ChatGPT iOS app does not currently support adding custom MCP servers. Check current account eligibility before relying on this connection.

## Security and operational notes

- The endpoint rejects requests without a valid MCP Bearer token.
- The CircleCI credential is server-side only and is never embedded in the client or response.
- Only HTTP GET requests are made to CircleCI.
- No tools for triggering, rerunning, cancelling, approving, or modifying pipelines are exposed.
- The project slug is fixed in source; callers cannot select another CircleCI project.
- Do not share either secret with ChatGPT in a normal conversation. Enter them only in the relevant provider's secret/environment-variable UI.
- If a token is exposed, revoke it at its provider and replace the corresponding Vercel environment variable.
- Vercel Hobby limits, CircleCI API limits, and CircleCI plan credits still apply. This bridge does not change CircleCI billing or restore GitHub Actions runner access.

## Smoke-test checklist

- [ ] Vercel deployment is Ready.
- [ ] Both Production environment variables are present.
- [ ] A redeployment after adding the variables is Ready.
- [ ] An unauthenticated POST to `/api/mcp` returns HTTP 401.
- [ ] ChatGPT MCP connection discovers the seven tools.
- [ ] `circleci_account` succeeds.
- [ ] `circleci_recent_pipelines` returns the latest `main` pipeline.
- [ ] A failed job can be inspected with `circleci_job_details` and its artifacts listed with `circleci_job_artifacts`.
