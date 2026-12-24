// Period reports with fixed lines: the engine shared by the financial statement
// and the performance report.
//
// Both are the same idea. A company reports a handful of figures for one period
// — a calendar year, or one quarter of it — and a fixed list of lines is read
// off them, some entered and some worked out. The lines are fixed rather than
// drawn from a registry so every company's report has the same shape and the
// companies can be laid side by side, a year be compared with the one before,
// and a margin always mean the same thing.
//
// This module holds what the two have in common: what a definition is, how a
// period is named and ordered, how growth between two periods is read, how the
// reports of one kind are laid out as a table, and how a figure is written and
// read. The lines themselves live in equity-financial-statement.ts and
// equity-performance-statement.ts.

// ── Definitions ─────────────────────────────────────────────────────────────

/**
 * What a line is: money in the portfolio's currency, a share (kept as a
 * fraction, shown as a percentage), or a count of things.
 */
export type LineKind = "money" | "percent" | "count";

export interface StatementLine<K extends string = string> {
  key: K;
  label: string;
  kind: LineKind;
  /** How the line is worked out, for the ones nobody types in. */
  formula?: string;
  /** A hint under the input, for the ones that are typed in. */
  hint?: string;
  /**
   * What to say when the sign flips between two periods instead of a
   * percentage, which would be meaningless across zero.
   */
  turned?: { positive: string; negative: string };
}

/** The entered figures: each a number, or null where the company didn't say. */
export type Figures<F extends string> = Record<F, number | null>;

/** Every line, entered and worked out. */
export type Values<L extends string> = Record<L, number | null>;

/**
 * What a period's lines may stand on besides its own figures.
 *
 * Both are optional in the sense that a report stands alone without them — the
 * lines that need them simply read blank. The previous period is the same
 * company's report for the period before this one, of the same kind; a year is
 * compared with the year before, a quarter with the quarter before.
 */
export interface ComputeContext<F extends string> {
  previous: Figures<F> | null;
  /** Revenue from the financial statement for the same period, if reported. */
  revenue: number | null;
}

/** A report standing alone: no period before it, no revenue to set it against. */
export const NO_CONTEXT: { previous: null; revenue: null } = { previous: null, revenue: null };

export interface StatementDefinition<F extends string, L extends string> {
  /** The figures entered, in the order the form asks for them. */
  figures: readonly F[];
  /** Every line, top to bottom, as the table shows them. */
  lines: readonly StatementLine<L>[];
  line: Record<L, StatementLine<L>>;
  compute(figures: Figures<F>, context: ComputeContext<F>): Values<L>;
}

export function defineStatement<F extends string, L extends string>(def: {
  figures: readonly F[];
  lines: readonly StatementLine<L>[];
  compute(figures: Figures<F>, context: ComputeContext<F>): Values<L>;
}): StatementDefinition<F, L> {
  return {
    ...def,
    line: Object.fromEntries(def.lines.map((line) => [line.key, line])) as Record<
      L,
      StatementLine<L>
    >,
  };
}

/**
 * The line a figure is entered on. Every figure is one of the lines — the ones
 * nobody types in are the rest — which is what the cast stands on.
 */
export function figureLine<F extends string, L extends string>(
  def: StatementDefinition<F, L>,
  key: F,
): StatementLine<L> {
  return def.line[key as unknown as L];
}

export function emptyFigures<F extends string>(def: StatementDefinition<F, string>): Figures<F> {
  return Object.fromEntries(def.figures.map((key) => [key, null])) as Figures<F>;
}

/** Whether the company said anything at all. */
export function hasAnyFigure<F extends string>(
  def: StatementDefinition<F, string>,
  figures: Figures<F>,
): boolean {
  return def.figures.some((key) => figures[key] != null);
}

/**
 * Several companies' figures added up, figure by figure, for a portfolio total.
 *
 * A figure is the sum of those who reported it, and null if nobody did. The
 * worked-out lines aren't summed — they are worked out again from the totals,
 * which is the only margin or ratio a portfolio has.
 */
export function sumFigures<F extends string>(
  def: StatementDefinition<F, string>,
  all: Figures<F>[],
): Figures<F> {
  const total = emptyFigures(def);
  for (const key of def.figures) {
    const reported = all.map((f) => f[key]).filter((v): v is number => v != null);
    total[key] = reported.length > 0 ? reported.reduce((a, b) => a + b, 0) : null;
  }
  return total;
}

/** Arithmetic that stays blank rather than guessing when an operand is. */
export function minus(a: number | null, b: number | null): number | null {
  return a == null || b == null ? null : a - b;
}

/**
 * A share, as a fraction. Null when there is nothing to share out of — a share
 * of zero isn't infinite, it's a question with no answer.
 */
export function ratio(part: number | null, whole: number | null): number | null {
  if (part == null || whole == null || whole === 0) return null;
  return part / whole;
}

// ── Periods ─────────────────────────────────────────────────────────────────

export type PeriodType = "YEAR" | "QUARTER";

export const PERIOD_TYPE_LABEL: Record<PeriodType, string> = {
  YEAR: "Yearly",
  QUARTER: "Quarterly",
};

/** "year" / "quarter", for sentences. */
export const PERIOD_WORD: Record<PeriodType, string> = {
  YEAR: "year",
  QUARTER: "quarter",
};

/**
 * One period. `quarter` is 0 for the whole year and 1–4 for a quarter — a
 * number rather than a nullable one so that a database unique key over it
 * holds, two nulls never being equal in Postgres.
 */
export interface Period {
  year: number;
  quarter: number;
}

export function periodTypeOf(period: Period): PeriodType {
  return period.quarter === 0 ? "YEAR" : "QUARTER";
}

/** "2025", or "Q3 2025". */
export function periodLabel(period: Period): string {
  return period.quarter === 0 ? String(period.year) : `Q${period.quarter} ${period.year}`;
}

/** A key that sorts and compares: "2025-0", "2025-3". */
export function periodKey(period: Period): string {
  return `${period.year}-${period.quarter}`;
}

export function samePeriod(a: Period, b: Period): boolean {
  return a.year === b.year && a.quarter === b.quarter;
}

/** Oldest first. */
export function comparePeriods(a: Period, b: Period): number {
  return a.year - b.year || a.quarter - b.quarter;
}

/** The period this one follows — the year before, or the quarter before. */
export function previousPeriod(period: Period): Period {
  if (period.quarter === 0) return { year: period.year - 1, quarter: 0 };
  if (period.quarter === 1) return { year: period.year - 1, quarter: 4 };
  return { year: period.year, quarter: period.quarter - 1 };
}

const FIRST_YEAR = 1990;
const LAST_YEAR = 2100;

/** Whether this is a period anyone could have reported on. */
export function isValidPeriod(period: Period): boolean {
  return (
    Number.isInteger(period.year) &&
    period.year >= FIRST_YEAR &&
    period.year <= LAST_YEAR &&
    Number.isInteger(period.quarter) &&
    period.quarter >= 0 &&
    period.quarter <= 4
  );
}

/** Which view to open on: whichever kind has reports, years first. */
export function defaultPeriodType(periods: Period[]): PeriodType {
  if (periods.length === 0) return "YEAR";
  return periods.some((p) => p.quarter === 0) ? "YEAR" : "QUARTER";
}

// ── Growth ──────────────────────────────────────────────────────────────────

/**
 * How a line moved between two periods.
 *
 * Three different answers, because the three are different questions. An
 * amount or a count grows by a percentage; a share moves by percentage points,
 * since "+11%" on a margin of 45% is ambiguous; and a line that crossed zero
 * has no percentage at all — a loss becoming a profit isn't "+227%", it's a
 * company that turned profitable, and that is what the table says.
 */
export type Growth =
  | { kind: "pct"; value: number }
  | { kind: "pp"; value: number }
  | { kind: "turned"; positive: boolean };

export function growthOf(
  line: StatementLine,
  previous: number | null,
  current: number | null,
): Growth | null {
  if (previous == null || current == null) return null;

  if (line.kind === "percent") {
    return { kind: "pp", value: (current - previous) * 100 };
  }

  if (previous < 0 && current >= 0) return { kind: "turned", positive: true };
  if (previous >= 0 && current < 0) return { kind: "turned", positive: false };
  // Growth from nothing isn't a percentage of anything.
  if (previous === 0) return current === 0 ? { kind: "pct", value: 0 } : null;

  // Against the size of the previous figure, so a loss that shrank reads as an
  // improvement rather than as a negative number getting less negative.
  return { kind: "pct", value: ((current - previous) / Math.abs(previous)) * 100 };
}

/** Both periods' lines against each other, line by line. */
export function growthBetween<L extends string>(
  lines: readonly StatementLine<L>[],
  previous: Values<L>,
  current: Values<L>,
): Record<L, Growth | null> {
  return Object.fromEntries(
    lines.map((line) => [line.key, growthOf(line, previous[line.key], current[line.key])]),
  ) as Record<L, Growth | null>;
}

// ── Reading a set of reports ────────────────────────────────────────────────

export interface StatementRecord<F extends string> extends Period {
  figures: Figures<F>;
}

export interface StatementColumn<T, L extends string> {
  statement: T;
  label: string;
  values: Values<L>;
}

export interface StatementTable<T, L extends string> {
  type: PeriodType;
  /** Oldest first, so the table reads left to right through time. */
  columns: StatementColumn<T, L>[];
  /** The latest period against the one before it, or null with fewer than two. */
  growth: {
    from: StatementColumn<T, L>;
    to: StatementColumn<T, L>;
    byLine: Record<L, Growth | null>;
  } | null;
}

/** Where a period's revenue comes from, for the lines that stand on it. */
export type RevenueLookup = (period: Period) => number | null;

/**
 * What one period stands on: the same company's report for the period before,
 * and the revenue reported for the period itself.
 *
 * Strictly the period before. With 2024 and 2026 reported but not 2025, 2026
 * stands on nothing — growth across a gap would be read as one year's growth
 * when it was two.
 */
export function contextFor<F extends string>(
  records: StatementRecord<F>[],
  period: Period,
  revenue?: RevenueLookup,
): ComputeContext<F> {
  const before = previousPeriod(period);
  const previous = records.find((r) => samePeriod(r, before)) ?? null;
  return {
    previous: previous?.figures ?? null,
    revenue: revenue?.(period) ?? null,
  };
}

/**
 * The reports of one kind — years, or quarters — laid out as a table.
 *
 * Only the two most recent periods are compared. With three or more columns a
 * growth figure between every pair would double the width of the table, and the
 * question the column answers is "how did the last period go".
 */
export function statementTable<F extends string, L extends string, T extends StatementRecord<F>>(
  def: StatementDefinition<F, L>,
  records: T[],
  type: PeriodType,
  revenue?: RevenueLookup,
): StatementTable<T, L> {
  const columns = records
    .filter((r) => periodTypeOf(r) === type)
    .sort(comparePeriods)
    .map((statement) => ({
      statement,
      label: periodLabel(statement),
      values: def.compute(statement.figures, contextFor(records, statement, revenue)),
    }));

  const to = columns[columns.length - 1];
  const from = columns[columns.length - 2];

  return {
    type,
    columns,
    growth:
      from && to
        ? { from, to, byLine: growthBetween(def.lines, from.values, to.values) }
        : null,
  };
}

// ── Formatting ──────────────────────────────────────────────────────────────

/**
 * "120,000", "(22,000)", "1,234.5". Negatives in brackets, the way a statement
 * writes them, so a loss can't be misread as a dash or a typo. Counts go
 * through this too; they simply never need the brackets.
 */
export function formatMoney(value: number | null): string {
  if (value == null) return "—";
  const digits = Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return value < 0 ? `(${digits})` : digits;
}

/** "45%", "-18.3%" — a share, from a fraction. */
export function formatPercent(fraction: number | null): string {
  if (fraction == null) return "—";
  return `${(fraction * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

/** A line's figure in the line's own terms. */
export function formatLineValue(line: StatementLine, value: number | null): string {
  return line.kind === "percent" ? formatPercent(value) : formatMoney(value);
}

/**
 * "360K", "(22K)", "1.2M" — a figure short enough to headline a tile. A share
 * is already short and is written in full; the exact amount is in the table.
 */
export function formatLineValueShort(line: StatementLine, value: number | null): string {
  if (value == null) return "—";
  if (line.kind === "percent") return formatPercent(value);
  const digits = Math.abs(value).toLocaleString("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return value < 0 ? `(${digits})` : digits;
}

/** A growth figure as one line of a tile, and which way it points. */
export interface GrowthSummary {
  /** "200% YoY", "5 percentage points", "Turned profitable in 2026", "No change YoY". */
  text: string;
  /** 1 up, -1 down, 0 unchanged; null when there is nothing to compare with. */
  moved: 1 | -1 | 0 | null;
  /** A turn across zero is said in words and carries no arrow. */
  turned: boolean;
}

/** A headline number: whole once it's in double digits, one decimal below. */
function headline(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 1 : 0 });
}

/**
 * How a line moved into the table's latest period, for a tile.
 *
 * The same reading as the table's growth column, said in full: the table can
 * write "+5 pp" beside a column headed "2025", a tile has to carry its own
 * context. Nothing to compare with is said too, since a blank under a headline
 * figure reads as an omission.
 */
export function summarizeGrowth<L extends string>(
  line: StatementLine<L>,
  table: Pick<StatementTable<unknown, L>, "type" | "growth">,
): GrowthSummary {
  const against = table.type === "YEAR" ? "YoY" : "QoQ";
  const none = (text: string): GrowthSummary => ({ text, moved: null, turned: false });

  if (!table.growth) return none(`First ${PERIOD_WORD[table.type]} reported`);
  const growth = table.growth.byLine[line.key];
  if (!growth) return none(`No ${table.growth.from.label} figure to compare`);

  if (growth.kind === "turned") {
    const words = line.turned ?? { positive: "Turned positive", negative: "Turned negative" };
    return {
      text: `${growth.positive ? words.positive : words.negative} in ${table.growth.to.label}`,
      moved: growth.positive ? 1 : -1,
      turned: true,
    };
  }

  const size = Math.abs(growth.value);
  if (size < 0.05) return { text: `No change ${against}`, moved: 0, turned: false };
  const moved = growth.value > 0 ? 1 : -1;
  if (growth.kind === "pp") {
    const n = headline(size);
    return { text: `${n} percentage point${n === "1" ? "" : "s"}`, moved, turned: false };
  }
  return { text: `${headline(size)}% ${against}`, moved, turned: false };
}

function signed(value: number, unit: string): string {
  const digits = Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (digits === "0") return `0${unit}`;
  return `${value > 0 ? "+" : "-"}${digits}${unit}`;
}

/** "+200%", "+5 pp", "Turned profitable", or a dash. */
export function formatGrowth(growth: Growth | null, line?: StatementLine): string {
  if (!growth) return "—";
  switch (growth.kind) {
    case "pct":
      return signed(growth.value, "%");
    case "pp":
      return signed(growth.value, " pp");
    case "turned": {
      const words = line?.turned ?? { positive: "Turned positive", negative: "Turned negative" };
      return growth.positive ? words.positive : words.negative;
    }
  }
}

// ── Reading what was typed ──────────────────────────────────────────────────

/**
 * A figure as somebody typed or pasted it: "120,000", "(22,000)", "-22000".
 * Blank is null — not reported — and anything that isn't a number is refused
 * rather than read as zero. A count has to be a whole number: there is no such
 * thing as half a customer.
 */
export function parseFigure(
  raw: string,
  options: { integer?: boolean } = {},
): { value: number | null } | { error: string } {
  const text = raw.trim();
  if (text === "") return { value: null };

  const bracketed = /^\((.*)\)$/.exec(text);
  const body = (bracketed ? bracketed[1] : text).replace(/,/g, "").replace(/\s+/g, "");
  if (!/^[-+]?\d+(\.\d+)?$|^[-+]?\.\d+$/.test(body)) {
    return { error: `"${text}" isn't a number` };
  }

  const value = Number(body);
  if (!Number.isFinite(value)) return { error: `"${text}" isn't a number` };
  if (options.integer && !Number.isInteger(value)) {
    return { error: `"${text}" isn't a whole number` };
  }
  return { value: bracketed ? -Math.abs(value) : value };
}

/** A stored figure back into the box, plainly, so it can be edited. */
export function figureToText(value: number | null): string {
  return value == null ? "" : String(value);
}
