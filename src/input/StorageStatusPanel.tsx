import { useCallback, useEffect, useState } from "react";
import { HardDrive, RefreshCw, ShieldCheck, Trash2, FolderOpen } from "lucide-react";
import {
  inspectInputStorage,
  requestInputStoragePersistence,
  listInputWorkspaces,
  deleteInputWorkspace,
  cleanupOrphanedOpfsAssets,
  type StoredInputWorkspaceSummary,
  type InputStorageStatus,
} from "./storage";

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "نامشخص";
  if (bytes < 1024) return `${bytes.toFixed(0)} بایت`;
  const units = ["کیلوبایت", "مگابایت", "گیگابایت", "ترابایت"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

export default function StorageStatusPanel({ activeWorkspaceId, onSelectWorkspace }: { activeWorkspaceId?: string | null; onSelectWorkspace?: (workspaceId: string) => void | Promise<void> }) {
  const [status, setStatus] = useState<InputStorageStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [message, setMessage] = useState("");
  const [workspaces, setWorkspaces] = useState<StoredInputWorkspaceSummary[]>([]);
  const [managing, setManaging] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await inspectInputStorage());
    } catch {
      setStatus({ supported: false, usageBytes: null, quotaBytes: null, persistent: null });
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    try { setWorkspaces(await listInputWorkspaces()); }
    catch { setMessage("فهرست فضاهای ذخیره‌شده قابل خواندن نیست؛ هیچ داده‌ای حذف نشده است."); }
  }, []);

  useEffect(() => { void refresh(); void refreshWorkspaces(); }, [refresh, refreshWorkspaces]);

  async function protectStorage() {
    setRequesting(true);
    setMessage("");
    try {
      const result = await requestInputStoragePersistence();
      await refresh();
      setMessage(
        result === true
          ? "مرورگر با حفاظت پایدارتر از داده‌های این برنامه موافقت کرد."
          : result === false
            ? "مرورگر درخواست را نپذیرفت؛ ذخیره محلی همچنان فعال است، اما تضمین ماندگاری وجود ندارد."
            : "این مرورگر امکان درخواست حفاظت پایدار را ارائه نمی‌کند.",
      );
    } catch {
      setMessage("درخواست حفاظت انجام نشد؛ وضعیت ذخیره محلی را دوباره بررسی کنید.");
    } finally {
      setRequesting(false);
    }
  }

  const percentage = status?.usageBytes !== null && status?.usageBytes !== undefined
    && status?.quotaBytes !== null && status?.quotaBytes !== undefined && status.quotaBytes > 0
    ? Math.max(0, Math.min(100, status.usageBytes / status.quotaBytes * 100))
    : null;

  return (
    <section className="input-storage-panel" aria-label="وضعیت فضای ذخیره‌سازی">
      <div className="input-storage-heading">
        <div><HardDrive size={17} /><strong>وضعیت فضای ذخیره‌سازی دستگاه</strong></div>
        <button type="button" className="input-storage-refresh" onClick={() => void refresh()} disabled={loading || requesting} aria-label="به‌روزرسانی وضعیت ذخیره‌سازی">
          <RefreshCw size={14} /> به‌روزرسانی
        </button>
      </div>
      {loading ? <p className="input-storage-muted">در حال بررسی ظرفیت ذخیره‌سازی…</p> : (
        <>
          <div className="input-storage-metrics">
            <span>مصرف تخمینی: <strong>{formatBytes(status?.usageBytes ?? null)}</strong></span>
            <span>سهمیه تخمینی: <strong>{formatBytes(status?.quotaBytes ?? null)}</strong></span>
          </div>
          {percentage !== null && <div className="input-storage-meter" role="progressbar" aria-label="درصد مصرف سهمیه تخمینی" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)}><span style={{ width: `${percentage}%` }} /></div>}
          <p className="input-storage-muted">
            {status?.persistent === true
              ? "حفاظت پایدارتر مرورگر فعال است."
              : status?.persistent === false
                ? "حفاظت پایدارتر هنوز فعال نیست؛ مرورگر ممکن است در شرایط کمبود فضا داده‌های محلی را پاک کند."
                : status?.supported
                  ? "وضعیت حفاظت پایدار از سوی مرورگر قابل تشخیص نیست."
                  : "این مرورگر اطلاعات کافی درباره سهمیه یا حفاظت پایدار ارائه نمی‌کند."}
          </p>
          {status?.supported && status.persistent !== true && (
            <button type="button" className="input-storage-protect" onClick={() => void protectStorage()} disabled={requesting}>
              <ShieldCheck size={15} /> {requesting ? "در حال درخواست…" : "درخواست حفاظت از داده‌های محلی"}
            </button>
          )}
        </>
      )}

      <div className="input-storage-workspaces">
        <div className="input-storage-heading">
          <div><FolderOpen size={16} /><strong>فضاهای ذخیره‌شده</strong></div>
        <p className="input-storage-muted">حذف فضای ذخیره‌شده در برگه‌های دیگر نیز اثر می‌گذارد؛ پیش از حذف مطمئن شوید همان فضا در برگهٔ دیگری باز نیست.</p>
          <button type="button" className="input-storage-refresh" onClick={() => { void refreshWorkspaces(); }} disabled={managing}>به‌روزرسانی فهرست</button>
        </div>
        {workspaces.length === 0 ? <p className="input-storage-muted">فضای ذخیره‌شده‌ای پیدا نشد.</p> : (
          <ul>
            {workspaces.map(item => (
              <li key={item.id}>
                <span><strong>{item.title || "مسئله بدون عنوان"}</strong><small>{new Date(item.updatedAt).toLocaleString()} · نسخه {item.schemaVersion}</small></span>
                {item.id === activeWorkspaceId ? <small>در حال استفاده</small> : (
                  <span className="input-storage-workspace-actions">
                  <button type="button" className="input-storage-refresh" disabled={managing || !onSelectWorkspace}
                    onClick={() => { if (onSelectWorkspace) void onSelectWorkspace(item.id); }}>
                    <FolderOpen size={13} /> بازکردن
                  </button>
                  <button type="button" className="input-storage-refresh" disabled={managing}
                    onClick={() => {
                      if (!window.confirm("این فضای ذخیره‌شده و فایل‌های پیوست آن برای همیشه از این دستگاه حذف شود؟ پیش از حذف، در صورت نیاز نسخهٔ پشتیبان بگیرید.")) return;
                      setManaging(true);
                      void deleteInputWorkspace(item.id).then(() => {
                        setMessage("فضای انتخاب‌شده حذف شد.");
                        return refreshWorkspaces();
                      }).catch(() => setMessage("حذف کامل نشد؛ اطلاعات نامطمئن دست‌نخورده باقی ماند."))
                        .finally(() => setManaging(false));
                    }}>
                    <Trash2 size={13} /> حذف
                  </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="input-storage-protect" disabled={managing}
          onClick={() => {
            if (!window.confirm("فقط فایل‌های OPFS بدون ارجاع که بیش از ۲۴ ساعت از آخرین تغییرشان گذشته پاک‌سازی شوند؟ فایل‌های متصل به پروژه‌ها حذف نمی‌شوند.")) return;
            setManaging(true);
            void cleanupOrphanedOpfsAssets().then(count => setMessage(`پاک‌سازی تمام شد؛ ${count} فایل یتیم قدیمی حذف شد.`))
              .catch(() => setMessage("پاک‌سازی انجام نشد؛ فایل‌های نامطمئن حفظ شدند."))
              .finally(() => setManaging(false));
          }}>
          <Trash2 size={14} /> پاک‌سازی فایل‌های یتیم قدیمی
        </button>
      </div>

      <p className="input-storage-disclaimer">این اعداد تخمینی‌اند و فضای آزاد قطعی را نشان نمی‌دهند. هیچ فایل یا پروژه‌ای به‌صورت خودکار حذف نمی‌شود.</p>
      {message && <p className="input-storage-message" role="status">{message}</p>}
    </section>
  );
}
