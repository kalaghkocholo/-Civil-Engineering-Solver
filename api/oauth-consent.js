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
  res.end(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize Civil CircleCI</title><style>body{font:16px/1.7 system-ui,sans-serif;max-width:620px;margin:36px auto;padding:0 18px;color:#17202a}input,button{box-sizing:border-box;width:100%;font:inherit;margin:8px 0;padding:12px;border:1px solid #9aa4ad;border-radius:8px}button{background:#17202a;color:white;font-weight:600;cursor:pointer}.panel{padding:16px;border:1px solid #ddd;border-radius:12px}#status{overflow-wrap:anywhere}.muted{color:#59636e;font-size:14px}</style><main><h1>Civil CircleCI — دسترسی خواندنی</h1><p>برای ورود، لینک یک‌بارمصرف به ایمیل حساب مجاز Civil فرستاده می‌شود. پس از بازکردن لینک، به همین صفحه برمی‌گردی و می‌توانی درخواست دسترسی خواندنی را بررسی و تأیید یا رد کنی. این اتصال امکان اجرای مجدد یا لغو Jobها را ندارد.</p><section class="panel"><form id="send-link"><label for="email">ایمیل حساب مجاز</label><input id="email" type="email" value="${safeEmail}" readonly autocomplete="username"><button type="submit">ارسال لینک ورود به ایمیل</button></form><div id="approval" hidden><p id="client"></p><button id="approve">تأیید دسترسی خواندنی</button><button id="deny" type="button">رد درخواست</button></div><p id="status" role="status" aria-live="polite"></p><p class="muted">لینک ورود را فقط خودت باز کن. آن را برای هیچ‌کس ارسال نکن.</p></section></main><script type="module">
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const supabase = createClient("${safeUrl}", "${safeKey}", { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce" } });
const authorizationId = "${safeId}";
const allowedEmail = "${safeEmail}";
const sendForm = document.getElementById("send-link"), approval = document.getElementById("approval"), status = document.getElementById("status"), clientText = document.getElementById("client");
let detailsLoading = false, detailsLoaded = false;
async function sendLink() {
  status.textContent = "در حال ارسال لینک ورود…";
  const callback = new URL(window.location.href);
  callback.hash = "";
  const { error } = await supabase.auth.signInWithOtp({ email: allowedEmail, options: { shouldCreateUser: false, emailRedirectTo: callback.toString() } });
  if (error) { const reason = [error.message, error.code ? "کد: " + error.code : "", error.status ? "HTTP: " + error.status : ""].filter(Boolean).join(" — "); status.textContent = "Supabase لینک را ارسال نکرد: " + (reason || "علت مشخص نشد"); return; }
  sendForm.hidden = true;
  status.textContent = "لینک ورود ارسال شد. ایمیل را باز کن و روی لینک ورود بزن؛ پس از بازگشت به این صفحه، درخواست تأیید نمایش داده می‌شود.";
}
async function loadDetails() {
  if (detailsLoading || detailsLoaded) return;
  detailsLoading = true;
  try {
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error) throw error;
    const client = data?.client ?? data?.oauth_client ?? {};
    clientText.textContent = "درخواست‌دهنده: " + (client.name || client.client_name || "OAuth client") + " — دامنه دسترسی: " + (data?.scopes || data?.scope || "openid email");
    sendForm.hidden = true; approval.hidden = false; detailsLoaded = true;
    status.textContent = "ورود موفق بود. درخواست را بررسی و تأیید یا رد کن.";
  } catch {
    status.textContent = "ورود انجام شد، اما جزئیات درخواست در دسترس نیست؛ اتصال را از ChatGPT دوباره آغاز کن.";
  } finally { detailsLoading = false; }
}
sendForm.addEventListener("submit", async (event) => { event.preventDefault(); await sendLink(); });
supabase.auth.onAuthStateChange((event, session) => {
  if (session?.user?.email?.toLowerCase() === allowedEmail && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
    void loadDetails();
  }
});
async function initializeAuth() {
  const callbackUrl = new URL(window.location.href);
  const authCode = callbackUrl.searchParams.get("code");
  if (authCode) {
    callbackUrl.searchParams.delete("code");
    window.history.replaceState({}, "", callbackUrl.pathname + callbackUrl.search + callbackUrl.hash);
    status.textContent = "در حال تکمیل ورود امن…";
    const { data, error } = await supabase.auth.exchangeCodeForSession(authCode);
    if (error) {
      status.textContent = "تکمیل ورود انجام نشد: " + error.message + ". اگر لینک را در مرورگر دیگری باز کرده‌ای، اتصال را از همان مرورگری که درخواست ورود را شروع کرده‌ای دوباره آغاز کن.";
      return;
    }
    if (data?.session?.user?.email?.toLowerCase() === allowedEmail) {
      await loadDetails();
    } else {
      status.textContent = "ورود انجام شد، اما حساب واردشده با حساب مجاز Civil مطابقت ندارد.";
    }
    return;
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    status.textContent = "بررسی نشست ورود ناموفق بود: " + error.message;
    return;
  }
  if (data?.session?.user?.email?.toLowerCase() === allowedEmail) {
    await loadDetails();
  }
}
void initializeAuth();
document.getElementById("approve").addEventListener("click", async () => {
  status.textContent = "در حال ثبت تأیید…";
  const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId);
  if (error || !data?.redirect_url) { status.textContent = "تأیید انجام نشد. دوباره تلاش کن."; return; }
  window.location.assign(data.redirect_url);
});
document.getElementById("deny").addEventListener("click", async () => {
  status.textContent = "در حال رد درخواست…";
  const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId);
  if (error || !data?.redirect_url) { status.textContent = "رد درخواست ثبت نشد."; return; }
  window.location.assign(data.redirect_url);
});
</script></html>`);
}
