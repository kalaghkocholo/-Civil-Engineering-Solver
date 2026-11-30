function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}
export default function handler(req, res) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline' https://esm.sh; connect-src https://oiufdwhoudfwnnpszecp.supabase.co; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  const authUrl = process.env.SUPABASE_AUTH_URL;
  const key = process.env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  const allowedEmail = process.env.CIVIL_MCP_ALLOWED_EMAIL;
  const id = typeof req.query?.authorization_id === "string" ? req.query.authorization_id : "";
  if (!authUrl || !key || !allowedEmail || !id || id.length > 200) {
    res.statusCode = 400;
    return res.end("<!doctype html><meta charset=utf-8><title>Civil authorization</title><p>Missing or invalid authorization request. Restart OAuth from ChatGPT.</p>");
  }
  const safeUrl = escapeHtml(authUrl), safeKey = escapeHtml(key), safeId = escapeHtml(id), safeEmail = escapeHtml(allowedEmail.trim().toLowerCase());
  res.end(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize Civil CircleCI</title><style>body{font:16px/1.7 system-ui,sans-serif;max-width:620px;margin:36px auto;padding:0 18px;color:#17202a}input,button{box-sizing:border-box;width:100%;font:inherit;margin:8px 0;padding:12px;border:1px solid #9aa4ad;border-radius:8px}button{background:#17202a;color:white;font-weight:600;cursor:pointer}.panel{padding:16px;border:1px solid #ddd;border-radius:12px}#status{overflow-wrap:anywhere}.muted{color:#59636e;font-size:14px}</style><main><h1>Civil CircleCI — دسترسی خواندنی</h1><p>با حساب مجاز Civil وارد شوید و فقط در صورت تأیید خودتان دسترسی خواندنی به وضعیت Pipelineها، Jobها و Artifactها را بدهید. این اتصال امکان اجرای مجدد یا لغو Jobها را ندارد.</p><section class="panel"><form id="send-code"><label for="email">ایمیل حساب مجاز</label><input id="email" type="email" value="${safeEmail}" readonly autocomplete="username"><button type="submit">ارسال کد ورود به ایمیل</button></form><form id="verify-code" hidden><label for="token">کد یک‌بارمصرف ارسال‌شده به ایمیل</label><input id="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" minlength="6" maxlength="8" required><button type="submit">تأیید کد و ورود</button><button id="resend" type="button">ارسال دوبارهٔ کد</button></form><div id="approval" hidden><p id="client"></p><button id="approve">تأیید دسترسی خواندنی</button><button id="deny" type="button">رد درخواست</button></div><p id="status" role="status" aria-live="polite"></p><p class="muted">کد ورود را فقط در همین صفحه وارد کنید؛ آن را برای هیچ‌کس ارسال نکنید.</p></section></main><script type="module">
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const supabase = createClient("${safeUrl}", "${safeKey}", { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
const authorizationId = "${safeId}";
const allowedEmail = "${safeEmail}";
const sendForm = document.getElementById("send-code"), verifyForm = document.getElementById("verify-code"), approval = document.getElementById("approval"), status = document.getElementById("status"), clientText = document.getElementById("client");
async function sendCode() {
  status.textContent = "در حال ارسال کد ورود…";
  const { error } = await supabase.auth.signInWithOtp({ email: allowedEmail, options: { shouldCreateUser: false } });
  if (error) { status.textContent = "ارسال کد ناموفق بود. تنظیمات ایمیل یا حساب مجاز را بررسی کنید."; return; }
  sendForm.hidden = true; verifyForm.hidden = false;
  status.textContent = "کد ورود ارسال شد. ایمیل خود را بررسی کنید.";
  document.getElementById("token").focus();
}
async function loadDetails() {
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error) throw error;
  const client = data?.client ?? data?.oauth_client ?? {};
  clientText.textContent = "درخواست‌دهنده: " + (client.name || client.client_name || "OAuth client") + " — دامنه دسترسی: " + (data?.scopes || data?.scope || "openid email");
  sendForm.hidden = true; verifyForm.hidden = true; approval.hidden = false;
  status.textContent = "لطفاً درخواست را بررسی و تأیید یا رد کنید.";
}
sendForm.addEventListener("submit", async (event) => { event.preventDefault(); await sendCode(); });
document.getElementById("resend").addEventListener("click", sendCode);
verifyForm.addEventListener("submit", async (event) => {
  event.preventDefault(); status.textContent = "در حال بررسی کد…";
  const token = document.getElementById("token").value.trim();
  const { error } = await supabase.auth.verifyOtp({ email: allowedEmail, token, type: "email" });
  if (error) { status.textContent = "کد نامعتبر یا منقضی شده است. دوباره بررسی کنید یا کد تازه بگیرید."; return; }
  try { await loadDetails(); } catch { status.textContent = "ورود موفق بود، اما بازیابی جزئیات درخواست ناموفق شد؛ OAuth را از ChatGPT دوباره آغاز کنید."; }
});
document.getElementById("approve").addEventListener("click", async () => {
  status.textContent = "در حال ثبت تأیید…";
  const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId);
  if (error || !data?.redirect_url) { status.textContent = "تأیید انجام نشد. دوباره تلاش کنید."; return; }
  window.location.assign(data.redirect_url);
});
document.getElementById("deny").addEventListener("click", async () => {
  status.textContent = "در حال رد درخواست…";
  const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId);
  if (error || !data?.redirect_url) { status.textContent = "رد درخواست ثبت نشد."; return; }
  window.location.assign(data.redirect_url);
});
supabase.auth.getSession().then(async ({ data }) => {
  if (data.session?.user?.email?.toLowerCase() === allowedEmail) {
    try { await loadDetails(); } catch { status.textContent = "نشست معتبر است اما جزئیات درخواست در دسترس نیست؛ از ChatGPT مجدداً شروع کنید."; }
  }
});
</script></html>`);
}