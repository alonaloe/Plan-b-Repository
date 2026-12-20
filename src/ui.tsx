import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { X, StickyNote, UserRound, CheckSquare, CalendarClock, FileText, Lightbulb, LayoutGrid, Sparkles, Car, BookOpen, Dumbbell, Heart, Briefcase, Home, Plane, Star, Flag, Users } from "lucide-react";
import { api, type CardType } from "./api";

/* ---------- Formatação ---------- */
export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const fmtMoney = (cents: number, currency: string) => (cents / 100).toLocaleString(currency === "USD" ? "en-US" : "pt-BR", { style: "currency", currency });
export const fmtDate = (iso: string | null | undefined, withTime = false) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
};
export const relDue = (iso: string | null) => {
  if (!iso) return { label: "sem prazo", tone: "muted" as const };
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000);
  const time = d.getHours() || d.getMinutes() ? ` ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "";
  if (d < now && diff < 0) return { label: `atrasada ${Math.abs(diff)}d`, tone: "danger" as const };
  if (diff === 0) return { label: `hoje${time}`, tone: d < now ? ("danger" as const) : ("accent" as const) };
  if (diff === 1) return { label: `amanhã${time}`, tone: "accent" as const };
  if (diff < 7) return { label: d.toLocaleDateString("pt-BR", { weekday: "long" }) + time, tone: "muted" as const };
  return { label: fmtDate(iso), tone: "muted" as const };
};
export const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/* ---------- Tipos de cartão ---------- */
export const CARD_TYPES: Record<CardType, { label: string; icon: typeof StickyNote; color: string }> = {
  nota: { label: "Nota", icon: StickyNote, color: "#e0a458" },
  contato: { label: "Contato", icon: UserRound, color: "#6fb3a8" },
  tarefa: { label: "Tarefa", icon: CheckSquare, color: "#d9826b" },
  evento: { label: "Evento", icon: CalendarClock, color: "#8fa8d6" },
  documento: { label: "Documento", icon: FileText, color: "#c9c0ae" },
  ideia: { label: "Ideia", icon: Lightbulb, color: "#c98bb9" },
};
export const PANEL_ICONS: Record<string, typeof StickyNote> = {
  "layout-grid": LayoutGrid, sparkles: Sparkles, car: Car, book: BookOpen, dumbbell: Dumbbell, heart: Heart,
  briefcase: Briefcase, home: Home, plane: Plane, star: Star, flag: Flag, users: Users,
};

/* ---------- Toasts ---------- */
type Toast = { id: number; text: string; tone: "ok" | "erro" };
const ToastCtx = createContext<(text: string, tone?: "ok" | "erro") => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: "ok" | "erro" = "ok") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "erro" ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => <div key={t.id} className={`toast toast-${t.tone}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Modal ---------- */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Empty({ icon: Icon, title, text, children }: { icon: typeof StickyNote; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon size={26} strokeWidth={1.4} /></div>
      <h4>{title}</h4>
      <p>{text}</p>
      {children}
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <div className="skeleton-list">{Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton" style={{ animationDelay: `${i * 80}ms` }} />)}</div>;
}

export function PageHead({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <div className="kicker">{kicker}</div>
        <h1>{title}</h1>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}

/** Carrega dados e recarrega quando o "pulso" global muda (ex.: o Núcleo alterou algo). */
export function useData<T>(path: string | null, pulse: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    try {
      const j = await api.get<T>(path);
      if (my === seq.current) { setData(j); setError(null); }
    } catch (e) {
      if (my === seq.current) setError((e as Error).message);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => { setLoading(true); load(); }, [load]);
  useEffect(() => { if (pulse) load(); }, [pulse, load]);
  return { data, setData, error, loading, reload: load };
}

export function ErrorNote({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="error-note">
      <strong>Não carregou.</strong> {error}
      {onRetry && <button className="btn btn-ghost btn-sm" onClick={onRetry}>Tentar de novo</button>}
    </div>
  );
}
