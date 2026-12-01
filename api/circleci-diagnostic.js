/**
 * Temporary, read-only CircleCI diagnostic endpoint.
 * Remove after one-time inspection. Fixed to the Civil repository and main branch.
 */
const PROJECT = "gh/kalaghkocholo/-Civil-Engineering-Solver";
const API = "https://circleci.com/api/v2";
async function get(path) {
  const token = (process.env.CIRCLECI_TOKEN || "").replace(/\s+/g, "");
  if (!token) throw new Error("CircleCI token is not configured");
  const r = await fetch(API + path, {headers:{Authorization:"Bearer " + token,Accept:"application/json"},cache:"no-store"});
  const body = await r.text();
  let data; try { data = body ? JSON.parse(body) : {}; } catch { data = {message:body.slice(0,500)}; }
  if (!r.ok) throw new Error("CircleCI API " + r.status + ": " + (data.message || "request failed"));
  return data;
}
export default async function handler(req,res) {
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  if (req.method !== "GET") { res.statusCode=405; return res.end(JSON.stringify({error:"GET only"})); }
  const u = new URL(req.url, "https://civil-circleci-bridge.vercel.app");
  const supplied = u.searchParams.get("key") || "";
  const expected = process.env.CIRCLECI_DIAGNOSTIC_KEY || "";
  if (!expected || supplied.length !== expected.length || supplied !== expected) { res.statusCode=404; return res.end(JSON.stringify({error:"Not found"})); }
  if (!(process.env.CIRCLECI_TOKEN || "").replace(/\s+/g, "")) { res.statusCode=500; return res.end(JSON.stringify({error:"CircleCI token is not configured"})); }
  try {
    const p = await get("/project/" + PROJECT + "/pipeline?branch=main");
    const pipelines = (p.items || []).slice(0,6);
    const detailed = await Promise.all(pipelines.map(async pipeline => {
      const w = await get("/pipeline/" + pipeline.id + "/workflow");
      const workflows = await Promise.all((w.items || []).map(async wf => {
        const j = await get("/workflow/" + wf.id + "/job");
        const jobs = await Promise.all((j.items || []).map(async job => {
          let steps = [];
          if (job.status === "failed" && Number.isInteger(job.job_number)) {
            const d = await get("/project/" + PROJECT + "/job/" + job.job_number);
            steps = (d.steps || []).map(step => ({name:step.name,actions:step.actions?.map(a=>({name:a.name,status:a.status,failed:a.failed}))}));
          }
          return {name:job.name,job_number:job.job_number,status:job.status,started_at:job.started_at,stopped_at:job.stopped_at,steps};
        }));
        return {name:wf.name,status:wf.status,created_at:wf.created_at,stopped_at:wf.stopped_at,jobs};
      }));
      return {id:pipeline.id,number:pipeline.number,state:pipeline.state,created_at:pipeline.created_at,updated_at:pipeline.updated_at,revision:pipeline.vcs?.revision,subject:pipeline.vcs?.commit?.subject,workflows};
    }));
    return res.end(JSON.stringify({project:PROJECT,branch:"main",pipelines:detailed},null,2));
  } catch(e) { res.statusCode=502; return res.end(JSON.stringify({error:e.message})); }
}
