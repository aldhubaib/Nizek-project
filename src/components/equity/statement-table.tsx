"use client";

// A period report as a table: one row per line, one column per period, and
// the latest period's move against the one before it at the end. Draws the
// financial statement and the performance report alike.
//
// Drawn the same way on the portfolio page and in the pitch, so a figure reads
// identically wherever it is met. Nothing here is coloured by direction: green
// for up would be a lie on a cost line, and the sign carries the direction.

import { cn } from "@/lib/utils";
import {
  formatGrowth,
  formatLineValue,
  type StatementDefinition,
  type StatementRecord,
  type StatementTable as StatementTableData,
} from "@/lib/equity-statement";

export function StatementTable<
  F extends string,
  L extends string,
  T extends StatementRecord<F> & { audited?: boolean },
>({
  definition,
  table,
  currency,
  className,
}: {
  definition: StatementDefinition<F, L>;
  table: StatementTableData<T, L>;
  currency: string;
  className?: string;
}) {
  const { columns, growth, type } = table;
  const growthTitle = growth ? `${growth.from.label} → ${growth.to.label}` : undefined;

  // A table of nothing but money says the currency once, in the corner. One
  // that mixes counts and money says it on the money lines instead, where a
  // blanket heading would put a currency on a customer count.
  const mixed = definition.lines.some((line) => line.kind === "count");

  return (
    <div className={cn("overflow-x-auto rounded-lg border border-border", className)}>
      <table className="w-full border-collapse text-s">
        <thead>
          <tr className="bg-muted/40">
            <th className="sticky left-0 z-10 min-w-[200px] border-e border-border bg-muted/40 px-3 py-2 text-start text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {mixed ? "Figures" : `Figures in ${currency}`}
            </th>
            {columns.map((column) => (
              <th
                key={column.label}
                className="min-w-[110px] px-3 py-2 text-end text-xs font-medium uppercase tracking-wide text-muted-foreground"
                title={column.statement.audited ? "Audited figures" : undefined}
              >
                {column.label}
                {column.statement.audited && (
                  <span className="ms-1 text-[10px] font-semibold normal-case tracking-normal text-success">
                    audited
                  </span>
                )}
              </th>
            ))}
            {growth && (
              <th
                className="min-w-[120px] border-s border-border px-3 py-2 text-end text-xs font-medium uppercase tracking-wide text-muted-foreground"
                title={growthTitle}
              >
                {type === "YEAR" ? "YoY growth" : "QoQ growth"}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {definition.lines.map((line) => {
            const worked = line.formula != null;
            const share = line.kind === "percent";
            return (
              <tr
                key={line.key}
                className={cn(
                  "border-t border-border",
                  worked && !share && "bg-primary/[0.04] font-medium",
                )}
              >
                <th
                  className={cn(
                    "sticky left-0 z-10 border-e border-border bg-card px-3 py-1.5 text-start font-normal text-foreground",
                    worked && !share && "bg-primary/[0.04] font-medium",
                    share && "text-muted-foreground",
                  )}
                  title={line.formula}
                >
                  <span className={cn(share && "ps-3")}>{line.label}</span>
                  {mixed && line.kind === "money" && (
                    <span className="ms-1.5 text-xs font-normal text-muted-foreground">{currency}</span>
                  )}
                </th>
                {columns.map((column) => (
                  <td
                    key={column.label}
                    className={cn(
                      "px-3 py-1.5 text-end tabular-nums",
                      share ? "text-muted-foreground" : "text-foreground",
                    )}
                  >
                    {formatLineValue(line, column.values[line.key])}
                  </td>
                ))}
                {growth && (
                  <td
                    className="border-s border-border px-3 py-1.5 text-end tabular-nums text-foreground"
                    title={growthTitle}
                  >
                    {formatGrowth(growth.byLine[line.key], line)}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
