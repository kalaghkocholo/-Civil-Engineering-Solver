import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send, Square } from "lucide-react";
import type { InputWorkspaceCanvasAIController } from "../input/InputWorkspace";
import { canSendCivilAIMessage, isCanvasChatRevisionCurrent } from "./canvas-chat-session";
import "./civil-chat.css";

export type ChatMessage = { role: "user" | "assistant"; content: string; workspaceId: string; revisionId: string };
export type CivilChatState = "idle" | "loading" | "cancelled" | "error" | "unavailable";
type GatewayError = { ok?: false; error?: { code?: string; message?: string } };
const MAX_MESSAGE_LENGTH = 12_000;
// Phase B1 has no configured provider or consent UI. Keep both gates closed.
const PROVIDER_CONFIGURED = false;
const REMOTE_PROCESSING_APPROVED = false;
const LOCAL_ONLY_NOTICE = "پیام شما فقط در همین نشست مرورگر می‌ماند. چون ارائه‌دهنده و رضایت صریح پردازش راه‌دور فعال نیست، هیچ درخواست دارای متن به سرور ارسال نمی‌شود. / Your message stays in this browser session. No message-bearing request is sent because no provider or explicit remote-processing consent is enabled.";

function storageKey(workspaceId: string, revisionId: string) {
  return `civil-ai-chat:v1:${encodeURIComponent(workspaceId)}:${encodeURIComponent(revisionId)}`;
}

export default function CivilChatPanel({ controller }: { controller: InputWorkspaceCanvasAIController | null }) {
  const snapshot = controller?.getSnapshot() ?? null;
  const workspaceId = snapshot?.document.metadata.id ?? null;
  const revisionId = snapshot?.document.revision.id ?? null;
  const key = workspaceId && revisionId ? storageKey(workspaceId, revisionId) : null;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<CivilChatState>("unavailable");
  const [notice, setNotice] = useState(LOCAL_ONLY_NOTICE);
  const [error, setError] = useState("");
  const activeMessages = messages.filter(item => item.workspaceId === workspaceId && item.revisionId === revisionId);
  const activeKey = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    if (activeKey.current !== key) {
      request.current?.abort();
      request.current = null;
      activeKey.current = key;
      setDraft("");
      setError("");
      setNotice(LOCAL_ONLY_NOTICE);
      setState("unavailable");
      if (!key) { setMessages([]); return; }
      try {
        const saved = sessionStorage.getItem(key);
        const parsed: unknown = saved ? JSON.parse(saved) : [];
        setMessages(Array.isArray(parsed) ? parsed.filter((item): item is ChatMessage =>
          item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string"
          && item.workspaceId === workspaceId && item.revisionId === revisionId) : []);
      } catch { setMessages([]); }
    }
    return () => { request.current?.abort(); };
  }, [key, workspaceId, revisionId]);

  function saveMessages(next: ChatMessage[]) {
    setMessages(next);
    if (key) {
      try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { setNotice("گفتگو در حافظهٔ این نشست نگهداری می‌شود؛ ذخیره‌سازی مرورگر در دسترس نیست. / Session-only conversation; browser storage is unavailable."); }
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || message.length > MAX_MESSAGE_LENGTH || state === "loading" || !controller || !key || !workspaceId || !revisionId) return;
    if (!canSendCivilAIMessage(PROVIDER_CONFIGURED, REMOTE_PROCESSING_APPROVED)) {
      setState("unavailable");
      setNotice(LOCAL_ONLY_NOTICE);
      return;
    }
    if (!isCanvasChatRevisionCurrent(controller, workspaceId, revisionId)) {
      setState("unavailable");
      setNotice("بوم تغییر کرده است؛ گفتگوی تازه‌ای برای نسخهٔ جاری آغاز کنید. / The canvas changed; start a new conversation for its current revision.");
      return;
    }
    const next = [...activeMessages, { role: "user" as const, content: message, workspaceId, revisionId }];
    saveMessages(next);
    setDraft("");
    setError("");
    setNotice("");
    setState("loading");
    const aborter = new AbortController();
    request.current = aborter;
    try {
      const response = await fetch("/api/civil-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false } }),
        signal: aborter.signal,
      });
      const payload = await response.json() as GatewayError & { status?: string; response?: unknown };
      if (!isCanvasChatRevisionCurrent(controller, workspaceId, revisionId) || activeKey.current !== key) {
        setState("unavailable");
        setNotice("پاسخ نسخهٔ قدیمی بوم کنار گذاشته شد. / A response for an old canvas revision was discarded.");
        return;
      }
      if (payload.error?.code === "provider_not_configured") {
        setState("unavailable");
        setNotice("هیچ ارائه‌دهندهٔ هوش مصنوعی پیکربندی نشده است. پیام شما فقط برای بررسی وضعیت به درگاه هم‌مبدأ فرستاده شد و پردازش هوش مصنوعی انجام نشد. / No AI provider is configured. Your message was sent only to the same-origin status gateway; no AI processing occurred.");
        return;
      }
      if (!response.ok || payload.status !== "completed") throw new Error(payload.error?.message || "Civil AI request failed.");
      const answer = typeof payload.response === "string" ? payload.response
        : payload.response && typeof payload.response === "object" && "answer" in payload.response
          && typeof payload.response.answer === "string" ? payload.response.answer : "";
      if (!answer) throw new Error("The gateway returned no assistant response.");
      saveMessages([...next, { role: "assistant", content: answer, workspaceId, revisionId }]);
      setState("idle");
    } catch (cause) {
      if (aborter.signal.aborted) { setState("cancelled"); return; }
      setState("error");
      setError(cause instanceof Error ? cause.message : "Civil AI request failed.");
    } finally {
      if (request.current === aborter) request.current = null;
    }
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setState("cancelled");
  }

  return <section className="civil-chat" aria-labelledby="civil-chat-title" dir="rtl" lang="fa">
    <div className="civil-chat-heading">
      <div><span className="civil-chat-eyebrow">دستیار Civil / CIVIL ASSISTANT</span><h2 id="civil-chat-title">گفتگو با دستیار مهندسی</h2></div>
      <span className={`civil-chat-status ${state === "unavailable" ? "is-unavailable" : ""}`} role="status">
        {state === "unavailable" ? "ارائه‌دهنده تنظیم نشده / Not configured" : state === "loading" ? "در حال بررسی / Checking" : "محلی و امن / Local gateway"}
      </span>
    </div>
    <p className="civil-chat-privacy">در این مرحله مدل هوش مصنوعی و رضایت پردازش راه‌دور فعال نیستند. متن پیام، فایل، تصویر، ترسیم و اطلاعات پروژه از دستگاه خارج نمی‌شوند؛ پاسخ ساختگی تولید نخواهد شد. / No AI model or remote-processing consent is enabled. Message text, files, drawings and project data stay on this device; no answer is simulated.</p>
    <CivilChatTranscript messages={activeMessages} state={state} notice={notice} error={error} />
    <form className="civil-chat-form" onSubmit={send}>
      <label htmlFor="civil-chat-input">پیام شما / Your message</label>
      <textarea id="civil-chat-input" dir="auto" style={{ unicodeBidi: "plaintext" }} value={draft} maxLength={MAX_MESSAGE_LENGTH}
        onChange={event => setDraft(event.target.value)} placeholder="پرسش را به فارسی یا انگلیسی بنویسید… / Ask in Persian or English…"
        aria-describedby="civil-chat-count" disabled={!controller || state === "loading"} />
      <div className="civil-chat-actions"><span id="civil-chat-count">{draft.length.toLocaleString()} / {MAX_MESSAGE_LENGTH.toLocaleString()}</span>
        {state === "loading" ? <button type="button" onClick={cancel}><Square size={15} /> لغو / Cancel</button>
          : <button type="submit" disabled={!draft.trim() || !controller || draft.length > MAX_MESSAGE_LENGTH || !canSendCivilAIMessage(PROVIDER_CONFIGURED, REMOTE_PROCESSING_APPROVED)}><Send size={15} /> ارسال / Send</button>}
      </div>
    </form>
  </section>;
}


export function CivilChatTranscript({ messages, state, notice, error }: {
  messages: readonly ChatMessage[];
  state: CivilChatState;
  notice: string;
  error: string;
}) {
  return <div className="civil-chat-log" aria-live="polite" aria-relevant="additions text">
    {messages.length === 0 && <p className="civil-chat-empty">پرسش خود را بنویسید. وضعیت نبود ارائه‌دهنده به‌روشنی اعلام می‌شود. / Enter a question. Provider availability is reported clearly.</p>}
    {messages.map((item, index) => <article className={`civil-chat-message ${item.role}`} key={`${item.revisionId}-${index}`}>
      <span>{item.role === "user" ? "شما / You" : "دستیار / Assistant"}</span>
      <p dir="auto" style={{ unicodeBidi: "plaintext" }}>{item.content}</p>
    </article>)}
    {state === "loading" && <p className="civil-chat-loading" role="status">در حال بررسی وضعیت درگاه… / Checking gateway status…</p>}
    {notice && <p className="civil-chat-notice" role="status" dir="auto">{notice}</p>}
    {error && <p className="civil-chat-error" role="alert" dir="auto">{error}</p>}
    {state === "cancelled" && <p className="civil-chat-notice" role="status">درخواست لغو شد. / Request cancelled.</p>}
  </div>;
}
