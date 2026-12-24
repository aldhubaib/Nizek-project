"use client";

// One kind of report read across every company at once: the same fixed lines
// for one chosen period, the companies added up where adding makes sense, and
// the companies ranked on the line the kind is judged by.
//
// Adding figures from different currencies together is the one thing this view
// must not do quietly. Nothing here converts, so where the companies report in
// different currencies the money lines are left out of the total — and a table
// of nothing but money has no total at all.

import { useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ChartFrame } from "@/components/equity/chart-frame";
import { SeriesArea, SERIES } from "@/components/equity/pitch-charts";
import type { Report, ReportKind } from "@/components/equity/report-kinds";
import { countMarkets } from "@/lib/markets";
import {
  PERIOD_TYPE_LABEL,
  PERIOD_WORD,
  comparePeriods,
  contextFor,
  defaultPeriodType,
  formatLineValue,
  formatMoney,
  periodKey,
  periodLabel,
  periodTypeOf,
  previousPeriod,
  samePeriod,
  sumFigures,
  type ComputeContext,
  type Figures,
  type Period,
  type PeriodType,
  type RevenueLookup,
  type StatementDefinition,
} from "@/lib/equity-statement";
import type { EquityPortfolioDTO } from "@/actions/equity";

function compactNumber(value: number) {
  return new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

const selectCls =
  "h-8 rounded-lg border border-border bg-card px-2 text-s text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40";

type Company<F extends string> = {
  id: string;
  name: string;
  currency: string;
  reports: Report<F>[];
  revenue: RevenueLookup | undefined;
};

/** The money figures taken out, for a total across currencies. */
function withoutMoney<F extends string>(
  def: StatementDefinition<F, string>,
  figures: Figures<F>,
): Figures<F> {
  const out = { ...figures };
  for (const line of def.lines) {
    if (line.kind === "money" && line.key in out) out[line.key as F] = null;
  }
  return out;
}

/**
 * The markets figure across companies: the countries they cover between them,
 * each once, so two companies in Kuwait are one market, not two. Only where
 * every report has its list — a count with no list behind it can't be told
 * apart from the others, so the figures are left to add up instead.
 */
function distinctMarkets<F extends string>(reports: (Report<F> | undefined)[]): number | null {
  const lists = reports.map((r) => r?.markets ?? []);
  return lists.every((list) => list.length > 0) ? countMarkets(lists.flat()) : null;
}

/**
 * The portfolio, added up for one period.
 *
 * Counts add across currencies; money only within one. The lines that stand on
 * the period before are worked out from the summed period before — but only
 * when every company has one, since a total that silently drops a company
 * between two periods would read as growth that never happened. The same goes
 * for revenue.
 */
function portfolioTotal<F extends string>(
  def: StatementDefinition<F, string>,
  rows: { company: Company<F>; report: Report<F>; context: ComputeContext<F> }[],
  period: Period,
  marketsKey: F | undefined,
) {
  if (rows.length < 2) return null;
  const currencies = new Set(rows.map((r) => r.company.currency));
  const mixed = currencies.size > 1;
  const clean = (figures: Figures<F>) => (mixed ? withoutMoney(def, figures) : figures);

  const figures = clean(sumFigures(def, rows.map((r) => r.report.figures)));
  if (def.figures.every((key) => figures[key] == null)) return null;

  const previous = rows.every((r) => r.context.previous != null)
    ? clean(sumFigures(def, rows.map((r) => r.context.previous as Figures<F>)))
    : null;
  const revenues = rows.map((r) => r.context.revenue);
  const revenue =
    !mixed && revenues.every((v): v is number => v != null)
      ? revenues.reduce((a, b) => a + b, 0)
      : null;

  // Markets are the one count that doesn't add: the same country in two
  // companies is still one market. Counted across the lists where they exist,
  // for this period and the one before alike so the growth compares like with like.
  let distinct: string | null = null;
  if (marketsKey) {
    const now = distinctMarkets(rows.map((r) => r.report));
    if (now != null) {
      figures[marketsKey] = now;
      distinct = def.line[marketsKey].label;
      if (previous) {
        const before = previousPeriod(period);
        previous[marketsKey] =
          distinctMarkets(
            rows.map((r) => r.company.reports.find((x) => samePeriod(x, before))),
          ) ?? previous[marketsKey];
      }
    }
  }

  return {
    period,
    currency: mixed ? null : [...currencies][0],
    mixed,
    /** The label of the line counted across the companies rather than added, if any. */
    distinct,
    values: def.compute(figures, { previous, revenue }),
  };
}

export function CrossProjectStatements<F extends string, L extends string>({
  kind,
  portfolios,
}: {
  kind: ReportKind<F, L>;
  portfolios: EquityPortfolioDTO[];
}) {
  const def = kind.definition;

  // Every company with its reports of this kind, and every report with its company.
  const companies = useMemo<Company<F>[]>(
    () =>
      portfolios.map((p) => ({
        id: p.id,
        name: p.project.name,
        currency: p.valuationCurrency,
        reports: kind.reportsOf(p),
        revenue: kind.revenueFor(p),
      })),
    [portfolios, kind],
  );
  const all = useMemo(
    () => companies.flatMap((company) => company.reports.map((report) => ({ report, company }))),
    [companies],
  );

  const [view, setView] = useState<PeriodType | null>(null);
  const shown = view ?? defaultPeriodType(all.map((a) => a.report));

  // The periods of this kind anyone reported, newest first for the picker.
  const periods = useMemo(() => {
    const seen = new Map<string, Period>();
    for (const { report } of all) {
      if (periodTypeOf(report) !== shown) continue;
      seen.set(periodKey(report), { year: report.year, quarter: report.quarter });
    }
    return [...seen.values()].sort(comparePeriods).reverse();
  }, [all, shown]);

  const [periodId, setPeriodId] = useState<string | null>(null);
  const period = periods.find((p) => periodKey(p) === periodId) ?? periods[0] ?? null;

  // One row per company that reported the chosen period, biggest first on the
  // line the kind is ordered by, so the table reads like a league table.
  const rows = useMemo(() => {
    if (!period) return [];
    return all
      .filter(({ report }) => samePeriod(report, period))
      .map(({ report, company }) => {
        const context = contextFor(company.reports, period, company.revenue);
        return { company, report, context, values: def.compute(report.figures, context) };
      })
      .sort(
        (a, b) => (b.values[kind.sortBy] ?? -Infinity) - (a.values[kind.sortBy] ?? -Infinity),
      );
  }, [all, period, def, kind.sortBy]);

  const total = useMemo(
    () => (period ? portfolioTotal(def, rows, period, kind.markets) : null),
    [def, rows, period, kind.markets],
  );
  const mixed = rows.length > 1 && new Set(rows.map((r) => r.company.currency)).size > 1;

  const rankLine = def.line[kind.rankBy.key];
  const ranked = [...rows]
    .filter((r) => r.values[kind.rankBy.key] != null)
    .sort((a, b) => (b.values[kind.rankBy.key] ?? 0) - (a.values[kind.rankBy.key] ?? 0));

  // A trend of one line across every period of this kind, one series per
  // company. A money line only in one currency: a USD company drawn beside a
  // KWD one at face value would look three times its size. A count has no
  // currency, so every company can be drawn.
  const trendable = def.lines.filter((line) => line.kind !== "percent");
  const [trendKey, setTrendKey] = useState<L>(kind.sortBy);
  const trendLine = def.line[trendKey];
  const trend = useMemo(() => {
    const labels = [...periods].reverse();
    const reporting = companies.filter((c) => c.reports.some((r) => periodTypeOf(r) === shown));
    const currencies = new Set(reporting.map((c) => c.currency));
    if (labels.length < 2) return null;
    if (trendLine.kind === "money" && currencies.size !== 1) return null;

    const series = reporting.map((company, i) => ({
      name: company.name,
      color: SERIES[i % SERIES.length],
      values: labels.map((p) => {
        const found = company.reports.find((r) => samePeriod(r, p));
        if (!found) return null;
        return def.compute(found.figures, contextFor(company.reports, p, company.revenue))[trendKey];
      }),
    }));
    return {
      currency: trendLine.kind === "money" ? [...currencies][0] : null,
      labels: labels.map(periodLabel),
      series: series.filter((s) => s.values.some((v) => v != null)),
    };
  }, [companies, periods, shown, trendKey, trendLine.kind, def]);

  if (all.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-12 text-center">
        <p className="text-s text-muted-foreground">{kind.nothingYet}</p>
      </div>
    );
  }

  const word = PERIOD_WORD[shown];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Reports
          <select
            value={shown}
            onChange={(e) => {
              setView(e.target.value as PeriodType);
              setPeriodId(null);
            }}
            className={selectCls}
          >
            {(["YEAR", "QUARTER"] as const).map((type) => (
              <option key={type} value={type}>
                {PERIOD_TYPE_LABEL[type]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Period
          <select
            value={period ? periodKey(period) : ""}
            onChange={(e) => setPeriodId(e.target.value)}
            disabled={periods.length === 0}
            className={selectCls}
          >
            {periods.length === 0 && <option value="">None reported</option>}
            {periods.map((p) => (
              <option key={periodKey(p)} value={periodKey(p)}>
                {periodLabel(p)}
              </option>
            ))}
          </select>
        </label>
        <p className="min-w-[240px] flex-1 pb-1.5 text-xs text-muted-foreground">
          Every company on the same {def.lines.length} lines for one period, in its own currency.{" "}
          {kind.footnote}
          {total
            ? total.currency
              ? ` The portfolio row adds the companies up in ${total.currency}.`
              : " The portfolio row adds the counts up."
            : ""}
          {total?.distinct
            ? ` ${total.distinct} counts each country once across the companies, not once per company.`
            : ""}
        </p>
      </div>

      {!period ? (
        <p className="text-s text-muted-foreground">
          No {PERIOD_TYPE_LABEL[shown].toLowerCase()} reports yet — try the other kind.
        </p>
      ) : (
        <>
          {/* ── Per company ── */}
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-s">
              <thead>
                <tr className="bg-muted/40">
                  <th className="sticky left-0 z-10 min-w-[170px] border-e border-border bg-muted/40 px-3 py-2 text-start text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {periodLabel(period)}
                  </th>
                  {def.lines.map((line) => (
                    <th
                      key={line.key}
                      className={cn(
                        "min-w-[100px] px-2 py-2 text-end text-xs font-medium uppercase tracking-wide text-muted-foreground",
                        line.kind === "percent" && "font-normal",
                      )}
                      title={line.formula}
                    >
                      {line.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.company.id} className="border-t border-border">
                    <th className="sticky left-0 z-10 border-e border-border bg-card px-3 py-1.5 text-start font-normal">
                      <Link
                        href={`/dashboard/equity/${row.company.id}`}
                        className="text-foreground no-underline hover:underline"
                      >
                        {row.company.name}
                      </Link>
                      <span className="ms-1.5 text-xs text-muted-foreground">
                        {row.company.currency}
                      </span>
                    </th>
                    {def.lines.map((line) => (
                      <td
                        key={line.key}
                        className={cn(
                          "px-2 py-1.5 text-end tabular-nums",
                          line.kind === "percent" ? "text-muted-foreground" : "text-foreground",
                        )}
                      >
                        {formatLineValue(line, row.values[line.key])}
                      </td>
                    ))}
                  </tr>
                ))}

                {/* The portfolio, added up. Set apart because it is the one row
                    here that isn't a company. */}
                {total && (
                  <tr className="border-t-2 border-border bg-primary/[0.05] font-medium">
                    <th className="sticky left-0 z-10 border-e border-border bg-primary/[0.05] px-3 py-2 text-start">
                      Portfolio
                      {total.currency && (
                        <span className="ms-1.5 text-xs font-normal text-muted-foreground">
                          {total.currency}
                        </span>
                      )}
                    </th>
                    {def.lines.map((line) => (
                      <td
                        key={line.key}
                        className={cn(
                          "px-2 py-2 text-end tabular-nums",
                          line.kind === "percent" ? "text-muted-foreground" : "text-foreground",
                        )}
                      >
                        {formatLineValue(line, total.values[line.key])}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-muted-foreground">
            A dash is a figure the company didn&apos;t report — or a line that can&apos;t be
            worked out without it.
            {total ? " The portfolio's worked-out lines come from the totals, not averaged." : ""}
          </p>

          {mixed && (
            <p className="rounded-lg border border-border px-3 py-2.5 text-xs text-muted-foreground">
              {total
                ? "The companies report in different currencies, so the money lines are left out of the portfolio row. Each company is shown in its own currency."
                : "The companies report in different currencies, so there is no portfolio total. Each company is shown in its own."}
            </p>
          )}

          {/* ── Ranking ── */}
          {ranked.length > 1 && (
            <div className="rounded-lg border border-border p-4">
              <p className="mb-3 text-xs uppercase tracking-wide text-muted-foreground">
                Ranked by {kind.rankBy.label} · {periodLabel(period)}
              </p>
              <div className="space-y-1.5">
                {ranked.map((row) => {
                  const value = row.values[kind.rankBy.key] ?? 0;
                  const widest = Math.max(
                    ...ranked.map((r) => Math.abs(r.values[kind.rankBy.key] ?? 0)),
                    Number.EPSILON,
                  );
                  return (
                    <div key={row.company.id} className="flex items-center gap-3">
                      <Link
                        href={`/dashboard/equity/${row.company.id}`}
                        className="w-36 shrink-0 truncate text-s text-foreground no-underline hover:underline"
                      >
                        {row.company.name}
                      </Link>
                      <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className={cn(
                            "absolute inset-y-0 start-0 rounded-full",
                            value < 0 ? "bg-destructive/60" : "bg-primary/70",
                          )}
                          // Scaled against the widest value on the list rather
                          // than against 100%, so a portfolio of thin margins is
                          // still legible as a ranking.
                          style={{ width: `${Math.min(100, (Math.abs(value) / widest) * 100)}%` }}
                        />
                      </div>
                      <span className="w-16 shrink-0 text-end text-s tabular-nums text-muted-foreground">
                        {formatLineValue(rankLine, row.values[kind.rankBy.key])}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Trend ── */}
          {trend && trend.series.length > 0 && (
            <ChartFrame
              title={`${trendLine.label} by company, ${word} by ${word}`}
              note={`Each company's ${trendLine.label.toLowerCase()}${
                trend.currency ? ` in ${trend.currency}` : ""
              }, one point per ${word} reported. A gap is a period the company has no report for.`}
              source={`${kind.title} · ${trend.series.length} ${
                trend.series.length === 1 ? "company" : "companies"
              }, ${trend.labels.length} ${word}s`}
              aside={
                <select
                  value={trendKey}
                  onChange={(e) => setTrendKey(e.target.value as L)}
                  aria-label="Line to chart"
                  className="h-7 rounded-md border border-border bg-card px-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
                >
                  {trendable.map((line) => (
                    <option key={line.key} value={line.key}>
                      {line.label}
                    </option>
                  ))}
                </select>
              }
              data={{
                columns: ["Period", ...trend.series.map((s) => s.name)],
                rows: trend.labels.map((label, i) => [
                  label,
                  ...trend.series.map((s) => formatMoney(s.values[i])),
                ]),
              }}
            >
              <SeriesArea
                labels={trend.labels}
                series={trend.series.map((s) => ({
                  ...s,
                  format: (value: number) =>
                    trend.currency ? `${formatMoney(value)} ${trend.currency}` : formatMoney(value),
                }))}
                format={compactNumber}
                axisFormat={compactNumber}
              />
            </ChartFrame>
          )}
        </>
      )}
    </div>
  );
}
