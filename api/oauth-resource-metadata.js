export default function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  const base = "https://civil-circleci-bridge.vercel.app";
  const auth = process.env.SUPABASE_AUTH_URL;
  if (!auth) { res.statusCode = 503; return res.end(JSON.stringify({ error: "OAuth authorization server is not configured." })); }
  return res.end(JSON.stringify({
    resource: base + "/api/mcp",
    authorization_servers: [auth.replace(/\\/$/, "") + "/auth/v1"],
    scopes_supported: ["openid", "email"],
    bearer_methods_supported: ["header"],
    resource_documentation: "https://github.com/kalaghkocholo/-Civil-Engineering-Solver/blob/main/docs/circleci-chatgpt-mcp-bridge.md"
  }));
}