"use client";

/**
 * Data grid for previews: sticky header, client-side sort, virtualized rows (thousands stay smooth),
 * numbers right-aligned in tabular mono. Square corners: data is not a card.
 */
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { cn } from "../../lib/cn";

export type GridColumn = { name: string; type?: string };
type Row = Record<string, unknown>;

const isNumeric = (type?: string) => !!type && /INT|DOUBLE|FLOAT|DECIMAL|REAL|NUMERIC/i.test(type);
const ROW_HEIGHT = 32;

function cell(v: unknown): string {
  if (v === null || v === undefined) return "–";
  if (typeof v === "number") return new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 4 }).format(v);
  if (typeof v === "string" || typeof v === "boolean" || typeof v === "bigint") return String(v);
  return JSON.stringify(v);
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return cell(a).localeCompare(cell(b), "cs");
}

export function DataGrid({
  columns,
  rows,
  height = 420,
  caption,
}: {
  columns: GridColumn[];
  rows: Row[];
  height?: number;
  caption?: string;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => compare(a[sort.key], b[sort.key]) * sort.dir);
  }, [rows, sort]);
  const scroller = useRef<HTMLDivElement>(null);
  // TanStack Virtual returns a fresh object each render, so the React compiler skips this component
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const items = virtual.getVirtualItems();
  const padTop = items[0]?.start ?? 0;
  const padBottom = virtual.getTotalSize() - (items.at(-1)?.end ?? 0);

  return (
    <div
      ref={scroller}
      tabIndex={0}
      aria-label={caption}
      className="overflow-auto rounded-[var(--radius-control)] border border-rule bg-surface"
      style={{ maxHeight: height }}
    >
      <table className="w-full border-collapse text-[13px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 z-10 bg-surface-2">
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.name;
              const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
              return (
                <th
                  key={c.name}
                  scope="col"
                  aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
                  className={cn(
                    "whitespace-nowrap border-b border-rule-strong px-3 py-2 font-medium text-ink-soft",
                    isNumeric(c.type) ? "text-right" : "text-left",
                  )}
                >
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-ink"
                    onClick={() => {
                      setSort((s) =>
                        s?.key !== c.name
                          ? { key: c.name, dir: 1 }
                          : s.dir === 1
                            ? { key: c.name, dir: -1 }
                            : null,
                      );
                    }}
                  >
                    {c.name}
                    <Icon className={cn("size-3", active ? "text-teal" : "text-slate/60")} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {padTop > 0 && (
            <tr aria-hidden="true">
              <td style={{ height: padTop }} colSpan={columns.length} />
            </tr>
          )}
          {items.map((vi) => {
            const r = sorted[vi.index] ?? {};
            return (
              <tr
                key={vi.key}
                className="odd:bg-surface even:bg-surface-2/60 hover:bg-teal-wash/60"
                style={{ height: ROW_HEIGHT }}
              >
                {columns.map((c) => (
                  <td
                    key={c.name}
                    className={cn(
                      "whitespace-nowrap border-b border-rule px-3 font-mono text-[12px] text-ink-soft",
                      isNumeric(c.type) ? "text-right" : "text-left",
                    )}
                  >
                    {cell(r[c.name])}
                  </td>
                ))}
              </tr>
            );
          })}
          {padBottom > 0 && (
            <tr aria-hidden="true">
              <td style={{ height: padBottom }} colSpan={columns.length} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
