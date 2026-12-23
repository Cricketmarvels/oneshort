import { motion, type HTMLMotionProps } from "motion/react";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

export function cx(...v: Array<string | false | null | undefined>) { return v.filter(Boolean).join(" "); }

/** Google Material Symbols (Rounded). `name` is the symbol's ligature, e.g. "sports_cricket". */
export function Icon({ name, size = 24, filled = false, className }: { name: string; size?: number; filled?: boolean; className?: string }) {
  return <span aria-hidden className={cx("material-symbols-rounded shrink-0", filled && "is-filled", className)} style={{ fontSize: size }}>{name}</span>;
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "hero";
type Size = "sm" | "md" | "lg";
const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-deep active:scale-[0.985] shadow-card",
  hero: "bg-ink text-on-accent hover:brightness-110 active:scale-[0.985] shadow-card",
  secondary: "bg-surface text-ink hairline hover:bg-surface-2 active:scale-[0.985]",
  ghost: "bg-transparent text-accent-deep hover:bg-accent-soft/60",
  danger: "bg-bad-soft text-bad hover:brightness-95",
};
const SIZE: Record<Size, string> = { sm: "min-h-11 px-4 text-small", md: "min-h-12 px-5 text-body", lg: "min-h-14 px-6 text-lead" };

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean; icon?: string; trailing?: string; full?: boolean };
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "primary", size = "md", loading, icon, trailing, full, className, children, disabled, ...rest }, ref) {
  return (
    <button ref={ref} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx("inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background,transform,filter] duration-200 disabled:opacity-50 disabled:pointer-events-none select-none", VARIANT[variant], SIZE[size], full && "w-full", className)} {...rest}>
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={size === "sm" ? 18 : 22} /> : null}
      {children}
      {trailing ? <Icon name={trailing} size={20} /> : null}
    </button>
  );
});

export function Spinner({ className }: { className?: string }) {
  return <span role="status" aria-label="Loading" className={cx("inline-block size-5 rounded-full border-2 border-current border-r-transparent animate-spin", className)} />;
}

export function Card({ className, children, onClick, ...rest }: HTMLMotionProps<"div"> & { children?: ReactNode }) {
  return (
    <motion.div onClick={onClick} whileTap={onClick ? { scale: 0.985 } : undefined}
      className={cx("rounded-card bg-surface hairline shadow-card p-5", onClick && "cursor-pointer", className)} {...rest}>
      {children}
    </motion.div>
  );
}

export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("kicker text-muted", className)}>{children}</div>;
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx("text-small text-ink-2", className)}>{children}</p>;
}

export function Divider({ className }: { className?: string }) { return <hr className={cx("border-0 h-px bg-line", className)} />; }

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null; leading?: string };
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, error, leading, id, className, ...rest }, ref) {
  const fid = id ?? `f-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <label htmlFor={fid} className={cx("block", className)}>
      <span className="text-small font-semibold text-ink-2">{label}</span>
      <span className={cx("mt-1.5 flex h-13 items-center gap-2 rounded-2xl bg-surface px-4 hairline transition-shadow focus-within:shadow-[inset_0_0_0_2px_var(--accent)]", error && "shadow-[inset_0_0_0_2px_var(--bad)]")}>
        {leading ? <Icon name={leading} size={20} className="text-muted" /> : null}
        <input ref={ref} id={fid} aria-invalid={!!error} aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined} className="flex-1 min-w-0 h-full outline-none text-body" {...rest} />
      </span>
      {error ? <span id={`${fid}-err`} role="alert" className="mt-1 block text-small text-bad">{error}</span>
        : hint ? <span id={`${fid}-hint`} className="mt-1 block text-micro text-muted">{hint}</span> : null}
    </label>
  );
});

type AreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string | null };
export function TextArea({ label, hint, error, id, className, ...rest }: AreaProps) {
  const fid = id ?? `t-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <label htmlFor={fid} className={cx("block", className)}>
      <span className="text-small font-semibold text-ink-2">{label}</span>
      <textarea id={fid} aria-invalid={!!error} className={cx("mt-1.5 w-full min-h-28 rounded-2xl bg-surface px-4 py-3 hairline outline-none text-body focus:shadow-[inset_0_0_0_2px_var(--accent)]", error && "shadow-[inset_0_0_0_2px_var(--bad)]")} {...rest} />
      {error ? <span role="alert" className="mt-1 block text-small text-bad">{error}</span> : hint ? <span className="mt-1 block text-micro text-muted">{hint}</span> : null}
    </label>
  );
}

export function Switch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} id={id} onClick={() => onChange(!checked)}
      className={cx("relative h-7 w-12 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-line-strong")}>
      <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 32 }} className={cx("absolute top-1 size-5 rounded-full bg-surface shadow", checked ? "left-6" : "left-1")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string; icon?: string }>; label?: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex rounded-full bg-surface-2 p-1 hairline">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} role="tab" aria-selected={on} onClick={() => onChange(o.value)} className={cx("relative flex-1 h-10 rounded-full text-small font-semibold transition-colors", on ? "text-ink" : "text-ink-2")}>
            {on ? <motion.span layoutId={`seg-${label ?? "x"}`} className="absolute inset-0 rounded-full bg-surface shadow-card" transition={{ type: "spring", stiffness: 500, damping: 38 }} /> : null}
            <span className="relative inline-flex items-center gap-1.5">{o.icon ? <Icon name={o.icon} size={18} /> : null}{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Chip({ children, on, onClick, icon, tone = "neutral" }: { children: ReactNode; on?: boolean; onClick?: () => void; icon?: string; tone?: "neutral" | "ok" | "warn" | "bad" | "dot" }) {
  const TONE = { neutral: "bg-surface-2 text-ink-2", ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", dot: "bg-dot-soft text-dot" }[tone];
  return (
    <button type="button" onClick={onClick} aria-pressed={onClick ? on : undefined} disabled={!onClick}
      className={cx("inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-small font-semibold transition-colors disabled:pointer-events-none", on ? "bg-accent text-on-accent" : TONE)}>
      {icon ? <Icon name={icon} size={16} /> : null}{children}
    </button>
  );
}

export function Avatar({ src, name, size = 44, className }: { src?: string | null; name: string; size?: number; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
  return src ? (
    <img src={src} alt="" width={size} height={size} className={cx("rounded-full object-cover bg-surface-2 shrink-0", className)} style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className={cx("inline-flex items-center justify-center rounded-full bg-accent-soft text-accent-deep font-semibold shrink-0", className)} style={{ width: size, height: size, fontSize: size * 0.4 }}>{initials}</span>
  );
}

export function Empty({ icon = "sports_cricket", title, body, action }: { icon?: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="rise flex flex-col items-center text-center gap-3 py-12 px-6">
      <span className="grid place-items-center size-16 rounded-full bg-accent-soft text-accent-deep"><Icon name={icon} size={32} /></span>
      <h3 className="text-title">{title}</h3>
      {body ? <Muted className="max-w-sm">{body}</Muted> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) { return <div aria-hidden className={cx("skeleton", className)} />; }

export function Dot({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-2.5 rounded-full bg-dot", className)} style={{ animation: "dot-pulse 2.4s ease-in-out infinite" }} />;
}
