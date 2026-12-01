/**
 * Civil read-only CircleCI MCP bridge.
 *
 * Required Vercel environment variables:
 *   MCP_ACCESS_TOKEN - signs the existing CircleCI OAuth helper's short-lived session cookies
 *   SUPABASE_AUTH_URL - dedicated Supabase OAuth 2.1 project URL
 *   SUPABASE_AUTH_PUBLISHABLE_KEY - public Supabase key used to validate user access tokens
 *   CIVIL_MCP_ALLOWED_EMAIL - single authorized Civil operator email
 *   CIRCLECI_TOKEN   - CircleCI OAuth token granted with Read scope
 *
 * This endpoint is intentionally read-only and restricted to the Civil repo.
 */
const PROJECT_SLUG = "gh/kalaghkocholo/-Civil-Engineering-Solver";
const CIRCLECI_API = "https://circleci.com/api/v2";
const PROTOCOL_VERSION = "2025-03-26";

const tools = [
  {
    name: "circleci_account",
    description: "Verify the configured CircleCI credential and return the authenticated account identity. Never returns credentials.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "circleci_recent_pipelines",
    description: "List recent CircleCI pipelines for Civil Engineering Solver on main (or a requested branch). Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Git branch; defaults to main." },
        limit: { type: "integer", minimum: 1, maximum: 20, description: "Maximum number of pipelines; defaults to 10." }
      },
      additionalProperties: false
    }
  },
  {
    name: "circleci_pipeline_details",
    description: "Get the state, commit, timestamps and trigger information for a CircleCI pipeline.",
    inputSchema: {
      type: "object",
      properties: { pipeline_id: { type: "string", description: "CircleCI pipeline UUID." } },
      required: ["pipeline_id"],
      additionalProperties: false
    }
  },
  {
    name: "circleci_pipeline_workflows",
    description: "List workflows belonging to a CircleCI pipeline, including workflow status and timestamps.",
    inputSchema: {
      type: "object",
      properties: { pipeline_id: { type: "string", description: "CircleCI pipeline UUID." } },
      required: ["pipeline_id"],
      additionalProperties: false
    }
  },
  {
    name: "circleci_workflow_jobs",
    description: "List jobs in a CircleCI workflow, including job number, status, executor and timing.",
    inputSchema: {
      type: "object",
      properties: { workflow_id: { type: "string", description: "CircleCI workflow UUID." } },
      required: ["workflow_id"],
      additionalProperties: false
    }
  },
  {
    name: "circleci_job_details",
    description: "Get the detailed status and step results for a CircleCI job in the Civil repository.",
    inputSchema: {
      type: "object",
      properties: { job_number: { type: "integer", minimum: 1, description: "CircleCI job number." } },
      required: ["job_number"],
      additionalProperties: false
    }
  },
  {
    name: "circleci_job_artifacts",
    description: "List artifacts produced by a CircleCI job, including FEM numerical evidence JSON/log files when present.",
    inputSchema: {
      type: "object",
      properties: { job_number: { type: "integer", minimum: 1, description: "CircleCI job number." } },
      required: ["job_number"],
      additionalProperties: false
    }
  }
];

const OAUTH_SECURITY_SCHEMES = [{ type: "oauth2", scopes: ["openid", "email"] }];
for (const tool of tools) {
  // OpenAI ChatGPT reads the top-level declaration; _meta mirrors it for
  // clients that still consume the backwards-compatible metadata location.
  tool.securitySchemes = OAUTH_SECURITY_SCHEMES;
  tool._meta = { securitySchemes: OAUTH_SECURITY_SCHEMES };
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function isAuthorized(req) {
  const authUrl = process.env.SUPABASE_AUTH_URL;
  const publishableKey = process.env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  const allowedEmail = (process.env.CIVIL_MCP_ALLOWED_EMAIL || "").trim().toLowerCase();
  const header = req.headers.authorization || "";
  if (!authUrl || !publishableKey || !allowedEmail || !header.startsWith("Bearer ")) return false;
  const token = header.slice(7);
  if (!token || token.length > 8192) return false;
  try {
    const response = await fetch(`${authUrl.replace(/\/$/, "")}/auth/v1/user`, {
      method: "GET",
      headers: { apikey: publishableKey, Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store"
    });
    if (!response.ok) return false;
    const user = await response.json();
    return typeof user.email === "string" && user.email.toLowerCase() === allowedEmail;
  } catch {
    return false;
  }
}

async function circleci(path) {
  const token = (process.env.CIRCLECI_TOKEN || "").replace(/\s+/g, "");
  if (!token) throw new Error("Server configuration is incomplete: CIRCLECI_TOKEN is not set.");
  const response = await fetch(`${CIRCLECI_API}${path}`, {
    method: "GET",
    headers: { "Authorization": `Bearer ${token}`, "Accept": "application/json" },
    cache: "no-store"
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: raw.slice(0, 1000) }; }
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : `CircleCI API returned HTTP ${response.status}.`;
    throw new Error(`CircleCI API error (${response.status}): ${message}`);
  }
  return data;
}

function requireUuid(value, label) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${label} must be a valid UUID.`);
  }
  return value;
}

async function callTool(name, args) {
  switch (name) {
    case "circleci_account":
      return await circleci("/me");
    case "circleci_recent_pipelines": {
      const branch = typeof args.branch === "string" && args.branch.trim() ? args.branch.trim() : "main";
      if (branch.length > 120 || /[\r\n]/.test(branch)) throw new Error("Invalid branch name.");
      const limit = Number.isInteger(args.limit) ? Math.min(20, Math.max(1, args.limit)) : 10;
      const data = await circleci(`/project/${PROJECT_SLUG}/pipeline?branch=${encodeURIComponent(branch)}`);
      return { project: PROJECT_SLUG, branch, items: (data.items || []).slice(0, limit), next_page_token: data.next_page_token || null };
    }
    case "circleci_pipeline_details":
      return await circleci(`/pipeline/${requireUuid(args.pipeline_id, "pipeline_id")}`);
    case "circleci_pipeline_workflows":
      return await circleci(`/pipeline/${requireUuid(args.pipeline_id, "pipeline_id")}/workflow`);
    case "circleci_workflow_jobs":
      return await circleci(`/workflow/${requireUuid(args.workflow_id, "workflow_id")}/job`);
    case "circleci_job_details":
      if (!Number.isInteger(args.job_number) || args.job_number < 1) throw new Error("job_number must be a positive integer.");
      return await circleci(`/project/${PROJECT_SLUG}/job/${args.job_number}`);
    case "circleci_job_artifacts":
      if (!Number.isInteger(args.job_number) || args.job_number < 1) throw new Error("job_number must be a positive integer.");
      return await circleci(`/project/${PROJECT_SLUG}/job/${args.job_number}/artifacts`);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization, content-type, mcp-protocol-version");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "POST") {
    // Preserve a discovery challenge for clients that probe the endpoint with GET.
    res.setHeader("WWW-Authenticate", 'Bearer resource_metadata="https://civil-circleci-bridge.vercel.app/.well-known/oauth-protected-resource/api/mcp"');
    return send(res, 405, { error: "Method not allowed. Use POST." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { return send(res, 400, rpcError(null, -32700, "Parse error")); }
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return send(res, 400, rpcError(body && body.id, -32600, "Invalid Request"));
  }

  const id = Object.prototype.hasOwnProperty.call(body, "id") ? body.id : undefined;
  if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") {
    res.statusCode = 202;
    return res.end();
  }
  if (id === undefined) {
    res.statusCode = 202;
    return res.end();
  }

  // MCP discovery must work before the user links OAuth. Only actual tool
  // execution is protected; the tools themselves declare their OAuth scheme.
  if (body.method === "tools/call" && !(await isAuthorized(req))) {
    const challenge = 'Bearer resource_metadata="https://civil-circleci-bridge.vercel.app/.well-known/oauth-protected-resource/api/mcp", error="invalid_token", error_description="Sign in to Civil to access CircleCI read-only tools."';
    return send(res, 200, {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: "Authentication required. Connect your Civil account to continue." }],
        _meta: { "mcp/www_authenticate": [challenge] },
        isError: true
      }
    });
  }

  if (body.method === "tools/call" && !process.env.CIRCLECI_TOKEN) {
    return send(res, 200, {
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: "Server configuration is incomplete: CIRCLECI_TOKEN is not set." }], isError: true }
    });
  }

  try {
    let result;
    if (body.method === "initialize") {
      result = {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "civil-circleci-readonly", version: "1.0.0" },
        instructions: "Read-only CircleCI access, restricted to kalaghkocholo/-Civil-Engineering-Solver. Use recent pipelines, workflow jobs, job details and artifacts to diagnose CI. No write, rerun or cancellation operations are exposed."
      };
    } else if (body.method === "ping") {
      result = {};
    } else if (body.method === "tools/list") {
      result = { tools };
    } else if (body.method === "tools/call") {
      const params = body.params || {};
      if (typeof params.name !== "string") throw new Error("Tool name is required.");
      const output = await callTool(params.name, params.arguments || {});
      result = { content: [{ type: "text", text: JSON.stringify(output, null, 2) }], isError: false };
    } else {
      return send(res, 200, rpcError(id, -32601, `Method not found: ${body.method}`));
    }
    return send(res, 200, { jsonrpc: "2.0", id, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    if (body.method === "tools/call") {
      return send(res, 200, {
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: message }], isError: true }
      });
    }
    return send(res, 200, rpcError(id, -32603, message));
  }
}
