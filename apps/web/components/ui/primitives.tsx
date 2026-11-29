"use client";

/** Radix-based primitives styled with Narrata tokens: tabs, select, switch, tooltip, dialog, badge. */
import * as DialogP from "@radix-ui/react-dialog";
import * as SelectP from "@radix-ui/react-select";
import * as SwitchP from "@radix-ui/react-switch";
import * as TabsP from "@radix-ui/react-tabs";
import * as TooltipP from "@radix-ui/react-tooltip";
import { Check, ChevronDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";

// ---------- tabs ----------
export const Tabs = TabsP.Root;

export function TabsList({ className, ...props }: ComponentProps<typeof TabsP.List>) {
  return (
    <TabsP.List className={cn("flex gap-1 overflow-x-auto border-b border-rule", className)} {...props} />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsP.Trigger>) {
  return (
    <TabsP.Trigger
      className={cn(
        "-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-[15px] font-semibold text-slate transition-colors hover:text-ink data-[state=active]:border-fis data-[state=active]:text-ink [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsP.Content>) {
  return <TabsP.Content className={cn("pt-5 focus-visible:outline-none", className)} {...props} />;
}

// ---------- select ----------
export function Select({
  value,
  onValueChange,
  options,
  id,
  placeholder,
  className,
  ariaLabel,
}: {
  value: string;
  onValueChange: (v: string) => void;
  options: readonly { value: string; label: ReactNode }[];
  id?: string;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <SelectP.Root value={value} onValueChange={onValueChange}>
      <SelectP.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          "inline-flex h-10 w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border border-rule-strong bg-surface px-3 text-[15px] text-ink transition-[border-color,box-shadow] hover:border-slate/60 focus:border-teal focus:shadow-[0_0_0_3px_var(--teal-wash)] focus:outline-none data-[placeholder]:text-slate",
          className,
        )}
      >
        <SelectP.Value placeholder={placeholder} />
        <SelectP.Icon>
          <ChevronDown className="size-4 text-slate" />
        </SelectP.Icon>
      </SelectP.Trigger>
      <SelectP.Portal>
        <SelectP.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface shadow-[var(--shadow-pop)]"
        >
          <SelectP.Viewport className="p-1">
            {options.map((o) => (
              <SelectP.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-pointer select-none items-center rounded-[var(--radius-control)] py-2 pl-8 pr-3 text-[15px] text-ink outline-none data-[highlighted]:bg-teal-wash"
              >
                <SelectP.ItemIndicator className="absolute left-2">
                  <Check className="size-4 text-teal" />
                </SelectP.ItemIndicator>
                <SelectP.ItemText>{o.label}</SelectP.ItemText>
              </SelectP.Item>
            ))}
          </SelectP.Viewport>
        </SelectP.Content>
      </SelectP.Portal>
    </SelectP.Root>
  );
}

// ---------- switch ----------
export function Switch({ className, ...props }: ComponentProps<typeof SwitchP.Root>) {
  return (
    <SwitchP.Root
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-rule-strong bg-surface-2 transition-colors data-[state=checked]:border-teal data-[state=checked]:bg-teal",
        className,
      )}
      {...props}
    >
      <SwitchP.Thumb className="block size-4 translate-x-1 rounded-full bg-surface shadow transition-transform data-[state=checked]:translate-x-6" />
    </SwitchP.Root>
  );
}

// ---------- tooltip ----------
export const TooltipProvider = TooltipP.Provider;

export function Tooltip({ content, children }: { content: ReactNode; children: ReactNode }) {
  return (
    <TooltipP.Root>
      <TooltipP.Trigger asChild>{children}</TooltipP.Trigger>
      <TooltipP.Portal>
        <TooltipP.Content
          sideOffset={6}
          className="z-50 max-w-xs rounded-[var(--radius-control)] bg-ink px-2.5 py-1.5 text-xs text-paper shadow-[var(--shadow-pop)]"
        >
          {content}
        </TooltipP.Content>
      </TooltipP.Portal>
    </TooltipP.Root>
  );
}

// ---------- dialog ----------
export const Dialog = DialogP.Root;
export const DialogTrigger = DialogP.Trigger;
export const DialogClose = DialogP.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const tc = useTranslations("common");
  return (
    <DialogP.Portal>
      <DialogP.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px]" />
      <DialogP.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-panel)] border border-rule bg-surface p-6 shadow-[var(--shadow-pop)] focus:outline-none",
          className,
        )}
      >
        <DialogP.Title className="font-display text-xl font-bold text-ink">{title}</DialogP.Title>
        {description && (
          <DialogP.Description className="mt-1 text-sm text-slate">{description}</DialogP.Description>
        )}
        <div className="mt-4">{children}</div>
        <DialogP.Close
          className="absolute right-3 top-3 rounded-[var(--radius-control)] p-1.5 text-slate hover:bg-surface-2 hover:text-ink"
          aria-label={tc("close")}
        >
          <X className="size-4" />
        </DialogP.Close>
      </DialogP.Content>
    </DialogP.Portal>
  );
}

// ---------- badge ----------
const BADGE = {
  neutral: "border-rule bg-surface-2 text-ink-soft",
  teal: "border-transparent bg-teal-wash text-teal-strong",
  story: "border-transparent bg-saffron-wash text-saffron-ink",
  danger: "border-transparent bg-danger-wash text-danger",
} as const;

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: keyof typeof BADGE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold",
        BADGE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
