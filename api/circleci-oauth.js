/**
 * CircleCI OAuth 2.0 DCR helper for the Civil read-only MCP bridge.
 *
 * iPhone-friendly flow: CircleCI requires a loopback redirect URI. Safari may
 * be unable to connect to that local address; the user can copy the resulting
 * callback URL from the address bar and paste it into this page to complete
 * the PKCE exchange. Each tab carries its own signed session in the POST form,
 * avoiding cross-tab cookie overwrites. The access token is shown once and must be stored in
 * Vercel as CIRCLECI_TOKEN. It is never written to source or a URL.
 *
 * Required Vercel Production env:
 *   MCP_ACCESS_TOKEN          - also signs the short-lived OAuth session cookie
 *   CIRCLECI_OAUTH_CLIENT_ID   - client_id returned by ?action=register
 */
import { createHmac, randomBytes, createHash, timingSafeEqual } from "node:crypto";

const CIRCLECI = "https://app.circleci.com";
const REDIRECT_URI = "http://127.0.0.1:19876/callback";
const COOKIE = "civil_circleci_oauth";
const COOKIE_TTL = 600;

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

function makePkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");
  return { verifier, challenge, state };
}

function sign(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function encodeSession(payload, secret) {
  const body = b64url(JSON.stringify(payload));
  return body + "." + sign(body, secret);
}

function decodeSession(value, secret) {
  if (typeof value !== "string" || value.length > 4096) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const expected = Buffer.from(sign(parts[0], secret));
  const supplied = Buffer.from(parts[1]);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (!payload || Date.now() - payload.issuedAt > COOKIE_TTL * 1000) return null;
    if (typeof payload.state !== "string" || typeof payload.verifier !== "string" || typeof payload.clientId !== "string") return null;
    return payload;
  } catch {
    return null;
  }
}

function setCookie(res, value, maxAge = COOKIE_TTL) {
  res.setHeader("Set-Cookie", `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/api/circleci-oauth; Max-Age=${maxAge}`);
}

function clearCookie(res) {
  setCookie(res, "", 0);
}

function page(res, status, title, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px/1.55 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 18px;color:#17202a}h1{font-size:1.45rem}p,li{overflow-wrap:anywhere}input,textarea,button{box-sizing:border-box;width:100%;font:inherit;margin:8px 0;padding:12px;border:1px solid #9aa4ad;border-radius:8px}button{background:#17202a;color:white;font-weight:600}textarea{min-height:110px}code{overflow-wrap:anywhere}</style><main><h1>${title}</h1>${body}</main></html>`);
}

function getCookie(req) {
  const raw = req.headers.cookie || "";
  const entry = raw.split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="));
  return entry ? decodeURIComponent(entry.slice(COOKIE.length + 1)) : "";
}

function parseBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    const params = new URLSearchParams(req.body);
    return Object.fromEntries(params.entries());
  }
  return {};
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

async function registerClient(req, res) {
  const existing = process.env.CIRCLECI_OAUTH_CLIENT_ID;
  if (existing) {
    return page(res, 200, "CircleCI OAuth client already configured",
      `<p>The configured client ID is <code>${escapeHtml(existing)}</code>.</p><p>Do not register again. Continue to <a href="/api/circleci-oauth?action=start">start authorization</a>.</p>`);
  }
  if (req.method === "GET") {
    return page(res, 200, "Register CircleCI OAuth client", '<p>This is a one-time action. Tap the button once, then save the returned client ID in Vercel as CIRCLECI_OAUTH_CLIENT_ID.</p><form method="post" action="/api/circleci-oauth?action=register"><button type="submit">Register OAuth client once</button></form>');
  }
  const response = await fetch(`${CIRCLECI}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({
      client_name: "Civil Engineering Solver — read-only CI diagnostics",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code"],
      response_types: ["code"]
    }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.client_id !== "string") {
    return page(res, 502, "CircleCI registration failed", `<p>CircleCI returned HTTP ${response.status}. Please retry later or inspect the CircleCI OAuth DCR documentation.</p>`);
  }
  return page(res, 200, "CircleCI OAuth client registered",
    `<p>Registration succeeded. Copy this client ID and add it to Vercel as a Production environment variable named <code>CIRCLECI_OAUTH_CLIENT_ID</code>.</p><textarea readonly>${escapeHtml(data.client_id)}</textarea><p><strong>Important:</strong> save it before leaving this page. Do not revisit the registration URL after saving it; DCR creates a new client each time.</p><p>Then redeploy the Vercel project and open <code>/api/circleci-oauth?action=start</code>.</p>`);
}

async function startAuthorization(req, res) {
  const secret = process.env.MCP_ACCESS_TOKEN;
  const clientId = process.env.CIRCLECI_OAUTH_CLIENT_ID;
  if (!secret || secret.length < 32) {
    return page(res, 503, "MCP_ACCESS_TOKEN is missing", "<p>Set a high-entropy MCP_ACCESS_TOKEN in Vercel Production environment variables (at least 32 characters), then redeploy.</p>");
  }
  if (!clientId) {
    return page(res, 503, "CircleCI OAuth client ID is missing", '<p>First visit <a href="/api/circleci-oauth?action=register">the one-time registration page</a>, save its client ID as CIRCLECI_OAUTH_CLIENT_ID in Vercel, and redeploy.</p>');
  }
  const { verifier, challenge, state } = makePkce();
  const session = encodeSession({ verifier, state, clientId, issuedAt: Date.now() }, secret);
  setCookie(res, session);
  const auth = new URL(`${CIRCLECI}/oauth/authorize`);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("client_id", clientId);
  auth.searchParams.set("redirect_uri", REDIRECT_URI);
  auth.searchParams.set("code_challenge", challenge);
  auth.searchParams.set("code_challenge_method", "S256");
  auth.searchParams.set("state", state);
  return page(res, 200, "Authorize Civil's read-only CircleCI access",
    `<ol><li>Tap <a href="${escapeHtml(auth.toString())}" target="_blank" rel="noopener noreferrer">Continue to CircleCI authorization</a>.</li><li>On CircleCI, choose <strong>Read</strong> only. If your organization uses SSO, authorize the Civil repository's organization.</li><li>After Allow, CircleCI redirects to a local address. If Safari says it cannot open the page, copy the complete URL from the address bar, return to this tab, and paste it below.</li></ol><form method="post" action="/api/circleci-oauth?action=exchange"><input type="hidden" name="session_token" value="${escapeHtml(session)}"><label for="callback">Full redirected callback URL</label><textarea id="callback" name="callback_url" required placeholder="http://127.0.0.1:19876/callback?code=...&state=..."></textarea><button type="submit">Exchange code securely</button></form><p>This page expires in 10 minutes. If it expires, start again. The authorization code is single-use.</p>`);
}

async function exchangeCode(req, res) {
  const secret = process.env.MCP_ACCESS_TOKEN;
  if (!secret) return page(res, 503, "Server not configured", "<p>MCP_ACCESS_TOKEN is missing in Vercel.</p>");
  const body = parseBody(req);
  // Prefer the signed per-tab form token. The cookie is only a backward-compatible
  // fallback because another OAuth tab can overwrite the shared cookie.
  const session = decodeSession(String(body.session_token || ""), secret) || decodeSession(getCookie(req), secret);
  clearCookie(res);
  if (!session) return page(res, 400, "Authorization session expired", '<p>Return to <a href="/api/circleci-oauth?action=start">start authorization</a> and try again.</p>');
  let callback;
  try {
    callback = new URL(String(body.callback_url || ""));
  } catch {
    return page(res, 400, "Invalid callback URL", "<p>Paste the complete URL shown in Safari after CircleCI redirects to the local callback address.</p>");
  }
  if (callback.protocol !== "http:" || callback.hostname !== "127.0.0.1" || callback.port !== "19876" || callback.pathname !== "/callback") {
    return page(res, 400, "Unexpected callback address", "<p>The URL must begin with <code>http://127.0.0.1:19876/callback</code>.</p>");
  }
  const returnedState = callback.searchParams.get("state") || "";
  const code = callback.searchParams.get("code") || "";
  const oauthError = callback.searchParams.get("error");
  if (oauthError) return page(res, 400, "CircleCI authorization was not approved", `<p>${escapeHtml(oauthError)}. Return to the authorization page and choose Allow.</p>`);
  if (!code || !returnedState || returnedState !== session.state) {
    return page(res, 400, "OAuth state validation failed", "<p>The authorization response did not match this session. Abort and restart the flow; do not exchange this code.</p>");
  }
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: session.clientId,
    redirect_uri: REDIRECT_URI,
    code_verifier: session.verifier
  });
  const response = await fetch(`${CIRCLECI}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
    body: form.toString(),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== "string") {
    return page(res, 502, "CircleCI token exchange failed", `<p>CircleCI returned HTTP ${response.status}. The code may have expired or already been used. Restart authorization and try once more.</p>`);
  }
  return page(res, 200, "Read-only CircleCI token issued",
    `<p>Token exchange succeeded. Copy the token now and save it in Vercel as a <strong>sensitive Production environment variable</strong> named <code>CIRCLECI_TOKEN</code>, then redeploy.</p><textarea readonly>${escapeHtml(data.access_token)}</textarea><p>This token is Read-scoped and expires in 90 days. It is shown only in this response; this bridge does not persist it. Never paste it into ChatGPT or a GitHub file.</p><p>After deployment, test <code>circleci_account</code> and <code>circleci_recent_pipelines</code> from your MCP client.</p>`);
}

export default async function handler(req, res) {
  const action = String(req.query?.action || "");
  try {
    if (action === "register" && (req.method === "GET" || req.method === "POST")) return await registerClient(req, res);
    if (action === "start" && req.method === "GET") return await startAuthorization(req, res);
    if (action === "exchange" && req.method === "POST") return await exchangeCode(req, res);
    res.setHeader("Allow", action === "exchange" ? "POST" : "GET");
    return page(res, 405, "Method not allowed", "<p>Use the documented GET or POST method for this action.</p>");
  } catch {
    return page(res, 500, "OAuth flow error", "<p>An unexpected error occurred. No credentials were returned. Retry or inspect the Vercel function logs.</p>");
  }
}
