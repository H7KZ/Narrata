import type { ComponentProps, LabelHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/cn";

const control =
  "w-full rounded-[var(--radius-control)] border border-rule-strong bg-surface px-3 text-[15px] text-ink placeholder:text-slate/70 transition-[border-color,box-shadow] hover:border-slate/60 focus:border-teal focus:shadow-[0_0_0_3px_var(--teal-wash)] focus:outline-none disabled:opacity-60 aria-[invalid=true]:border-danger";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "min-h-24 py-2 leading-relaxed", className)} {...props} />;
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-[15px] font-semibold text-ink", className)} {...props} />;
}

/** Label, control, and a hint or error underneath, wired with ids for screen readers. */
export function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm leading-snug text-slate">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
