import { describe, it, expect } from "vitest";
import {
  NO_CONTEXT,
  comparePeriods,
  contextFor,
  defaultPeriodType,
  emptyFigures,
  figureToText,
  formatGrowth,
  formatLineValue,
  formatLineValueShort,
  formatMoney,
  formatPercent,
  growthOf,
  hasAnyFigure,
  isValidPeriod,
  parseFigure,
  periodLabel,
  periodTypeOf,
  previousPeriod,
  statementTable,
  sumFigures,
  summarizeGrowth,
} from "@/lib/equity-statement";
import {
  FINANCIAL,
  type FinancialFigures,
  type FinancialLineKey,
} from "@/lib/equity-financial-statement";

// The two years of the statement this module was built from, exactly as they
// were handed over: every expected figure below is one from that table.
const Y2025: FinancialFigures = {
  revenue: 120_000,
  costOfRevenue: 66_000,
  operatingExpenses: 76_000,
  netProfit: -26_000,
  cashBalance: 51_000,
  totalAssets: 82_000,
};
const Y2026: FinancialFigures = {
  revenue: 360_000,
  costOfRevenue: 180_000,
  operatingExpenses: 145_000,
  netProfit: 27_000,
  cashBalance: 123_000,
  totalAssets: 201_000,
};

const compute = (figures: FinancialFigures) => FINANCIAL.compute(figures, NO_CONTEXT);

describe("the financial lines", () => {
  it("read top to bottom in the order of a statement", () => {
    expect(FINANCIAL.lines.map((l) => l.label)).toEqual([
      "Revenue",
      "Cost of Revenue",
      "Gross Profit",
      "Gross Margin",
      "Operating Expenses (excl. D&A)",
      "EBITDA",
      "EBITDA Margin",
      "Net Profit / Loss",
      "Net Profit Margin",
      "Cash Balance",
      "Total Assets",
    ]);
  });

  it("say how every worked-out line is worked out", () => {
    const worked = FINANCIAL.lines.filter((l) => l.formula).map((l) => l.key);
    expect(worked).toEqual(["grossProfit", "grossMargin", "ebitda", "ebitdaMargin", "netMargin"]);
  });

  it("are all reachable by key", () => {
    expect(FINANCIAL.line.ebitda.label).toBe("EBITDA");
    expect(FINANCIAL.line.revenue.kind).toBe("money");
  });
});

describe("the financial statement", () => {
  it("works the loss-making year out", () => {
    const values = compute(Y2025);
    expect(values.grossProfit).toBe(54_000);
    expect(values.grossMargin).toBeCloseTo(0.45);
    expect(values.ebitda).toBe(-22_000);
    expect(values.ebitdaMargin).toBeCloseTo(-0.1833, 3);
    expect(values.netMargin).toBeCloseTo(-0.2167, 3);
  });

  it("works the profitable year out", () => {
    const values = compute(Y2026);
    expect(values.grossProfit).toBe(180_000);
    expect(values.grossMargin).toBeCloseTo(0.5);
    expect(values.ebitda).toBe(35_000);
    expect(values.ebitdaMargin).toBeCloseTo(0.0972, 3);
    expect(values.netMargin).toBeCloseTo(0.075);
  });

  it("passes the entered figures straight through", () => {
    const values = compute(Y2025);
    expect(values.revenue).toBe(120_000);
    expect(values.cashBalance).toBe(51_000);
    expect(values.totalAssets).toBe(82_000);
  });

  it("leaves a worked-out line blank when a figure under it is", () => {
    const values = compute({ ...Y2025, costOfRevenue: null });
    expect(values.grossProfit).toBeNull();
    expect(values.grossMargin).toBeNull();
    expect(values.ebitda).toBeNull();
    expect(values.ebitdaMargin).toBeNull();
    // Net profit doesn't stand on cost of revenue, so it still reads.
    expect(values.netMargin).toBeCloseTo(-0.2167, 3);
  });

  it("has no margin on zero revenue", () => {
    const values = compute({ ...Y2025, revenue: 0 });
    expect(values.grossProfit).toBe(-66_000);
    expect(values.grossMargin).toBeNull();
    expect(values.netMargin).toBeNull();
  });
});

describe("figures", () => {
  it("start blank", () => {
    expect(hasAnyFigure(FINANCIAL, emptyFigures(FINANCIAL))).toBe(false);
    expect(Object.keys(emptyFigures(FINANCIAL)).sort()).toEqual([...FINANCIAL.figures].sort());
  });

  it("count as reported once one figure is in", () => {
    expect(hasAnyFigure(FINANCIAL, { ...emptyFigures(FINANCIAL), cashBalance: 0 })).toBe(true);
  });

  it("add companies up figure by figure", () => {
    const total = sumFigures(FINANCIAL, [Y2025, Y2026]);
    expect(total.revenue).toBe(480_000);
    expect(total.netProfit).toBe(1_000);
  });

  it("add only those who reported a figure, and leave it blank if nobody did", () => {
    const total = sumFigures(FINANCIAL, [
      { ...Y2025, totalAssets: null },
      { ...Y2026, totalAssets: null, cashBalance: null },
    ]);
    expect(total.cashBalance).toBe(51_000);
    expect(total.totalAssets).toBeNull();
  });
});

describe("periods", () => {
  it("tells a year from a quarter by the quarter being zero", () => {
    expect(periodTypeOf({ year: 2025, quarter: 0 })).toBe("YEAR");
    expect(periodTypeOf({ year: 2025, quarter: 3 })).toBe("QUARTER");
  });

  it("labels them the way a statement does", () => {
    expect(periodLabel({ year: 2025, quarter: 0 })).toBe("2025");
    expect(periodLabel({ year: 2025, quarter: 3 })).toBe("Q3 2025");
  });

  it("orders oldest first, a year's quarters in order", () => {
    const sorted = [
      { year: 2026, quarter: 1 },
      { year: 2025, quarter: 4 },
      { year: 2025, quarter: 2 },
    ].sort(comparePeriods);
    expect(sorted.map(periodLabel)).toEqual(["Q2 2025", "Q4 2025", "Q1 2026"]);
  });

  it("knows the period before, across a year end", () => {
    expect(previousPeriod({ year: 2026, quarter: 0 })).toEqual({ year: 2025, quarter: 0 });
    expect(previousPeriod({ year: 2026, quarter: 1 })).toEqual({ year: 2025, quarter: 4 });
    expect(previousPeriod({ year: 2026, quarter: 3 })).toEqual({ year: 2026, quarter: 2 });
  });

  it("refuses a period nobody could have reported on", () => {
    expect(isValidPeriod({ year: 2025, quarter: 0 })).toBe(true);
    expect(isValidPeriod({ year: 2025, quarter: 4 })).toBe(true);
    expect(isValidPeriod({ year: 2025, quarter: 5 })).toBe(false);
    expect(isValidPeriod({ year: 2025.5, quarter: 0 })).toBe(false);
    expect(isValidPeriod({ year: 1850, quarter: 0 })).toBe(false);
  });

  it("opens on years when there are any, otherwise on quarters", () => {
    expect(defaultPeriodType([])).toBe("YEAR");
    expect(defaultPeriodType([{ year: 2025, quarter: 2 }])).toBe("QUARTER");
    expect(
      defaultPeriodType([
        { year: 2025, quarter: 2 },
        { year: 2025, quarter: 0 },
      ]),
    ).toBe("YEAR");
  });
});

describe("what a period stands on", () => {
  const records = [
    { year: 2024, quarter: 0, figures: Y2025 },
    { year: 2026, quarter: 0, figures: Y2026 },
    { year: 2026, quarter: 1, figures: Y2026 },
  ];

  it("is the report for the period just before, of the same kind", () => {
    expect(contextFor(records, { year: 2025, quarter: 0 }).previous).toBe(Y2025);
    expect(contextFor(records, { year: 2026, quarter: 2 }).previous).toBe(Y2026);
  });

  it("is nothing across a gap, and nothing for a first report", () => {
    expect(contextFor(records, { year: 2026, quarter: 0 }).previous).toBeNull();
    expect(contextFor(records, { year: 2024, quarter: 0 }).previous).toBeNull();
  });

  it("carries the revenue it's given for the period", () => {
    const ctx = contextFor(records, { year: 2026, quarter: 0 }, (p) => (p.year === 2026 ? 99 : null));
    expect(ctx.revenue).toBe(99);
    expect(contextFor(records, { year: 2026, quarter: 0 }).revenue).toBeNull();
  });
});

describe("growth", () => {
  const before = compute(Y2025);
  const after = compute(Y2026);
  const grow = (key: FinancialLineKey) =>
    formatGrowth(growthOf(FINANCIAL.line[key], before[key], after[key]), FINANCIAL.line[key]);

  it("reads the money lines as a percentage", () => {
    expect(grow("revenue")).toBe("+200%");
    expect(grow("costOfRevenue")).toBe("+172.7%");
    expect(grow("grossProfit")).toBe("+233.3%");
    expect(grow("operatingExpenses")).toBe("+90.8%");
    expect(grow("cashBalance")).toBe("+141.2%");
    expect(grow("totalAssets")).toBe("+145.1%");
  });

  it("reads the margins in percentage points", () => {
    expect(grow("grossMargin")).toBe("+5 pp");
    expect(grow("ebitdaMargin")).toBe("+28.1 pp");
    expect(grow("netMargin")).toBe("+29.2 pp");
  });

  it("says a line turned rather than giving a percentage across zero", () => {
    expect(grow("ebitda")).toBe("Turned positive");
    expect(grow("netProfit")).toBe("Turned profitable");
  });

  it("says so the other way too", () => {
    const line = FINANCIAL.line.netProfit;
    expect(formatGrowth(growthOf(line, 27_000, -26_000), line)).toBe("Turned loss-making");
  });

  it("reads a shrinking loss as an improvement", () => {
    const line = FINANCIAL.line.netProfit;
    expect(formatGrowth(growthOf(line, -26_000, -13_000), line)).toBe("+50%");
    expect(formatGrowth(growthOf(line, -13_000, -26_000), line)).toBe("-100%");
  });

  it("has nothing to say from zero, or from a blank", () => {
    const line = FINANCIAL.line.revenue;
    expect(growthOf(line, 0, 50_000)).toBeNull();
    expect(growthOf(line, null, 50_000)).toBeNull();
    expect(growthOf(line, 50_000, null)).toBeNull();
    expect(formatGrowth(null)).toBe("—");
  });

  it("writes no sign on no change", () => {
    const line = FINANCIAL.line.revenue;
    expect(formatGrowth(growthOf(line, 100, 100), line)).toBe("0%");
    expect(formatGrowth(growthOf(line, 0, 0), line)).toBe("0%");
  });
});

describe("statementTable", () => {
  const statements = [
    { id: "q1", year: 2026, quarter: 1, figures: Y2026 },
    { id: "y26", year: 2026, quarter: 0, figures: Y2026 },
    { id: "y25", year: 2025, quarter: 0, figures: Y2025 },
  ];

  it("lays the years out oldest first and compares the last two", () => {
    const table = statementTable(FINANCIAL, statements, "YEAR");
    expect(table.columns.map((c) => c.label)).toEqual(["2025", "2026"]);
    expect(table.growth?.from.label).toBe("2025");
    expect(table.growth?.to.label).toBe("2026");
    expect(formatGrowth(table.growth?.byLine.revenue ?? null)).toBe("+200%");
  });

  it("keeps quarters and years apart", () => {
    const table = statementTable(FINANCIAL, statements, "QUARTER");
    expect(table.columns.map((c) => c.label)).toEqual(["Q1 2026"]);
    expect(table.growth).toBeNull();
  });

  it("is empty for a kind nobody has reported", () => {
    const table = statementTable(FINANCIAL, [statements[0]], "YEAR");
    expect(table.columns).toEqual([]);
    expect(table.growth).toBeNull();
  });
});

describe("formatting", () => {
  it("writes money with brackets for a loss", () => {
    expect(formatMoney(120_000)).toBe("120,000");
    expect(formatMoney(-22_000)).toBe("(22,000)");
    expect(formatMoney(1234.5)).toBe("1,234.5");
    expect(formatMoney(0)).toBe("0");
    expect(formatMoney(null)).toBe("—");
  });

  it("writes a margin as a percentage with at most one decimal", () => {
    expect(formatPercent(0.45)).toBe("45%");
    expect(formatPercent(-0.18333)).toBe("-18.3%");
    expect(formatPercent(0.0972)).toBe("9.7%");
    expect(formatPercent(null)).toBe("—");
  });

  it("picks the format from the line", () => {
    expect(formatLineValue(FINANCIAL.line.grossMargin, 0.5)).toBe("50%");
    expect(formatLineValue(FINANCIAL.line.ebitda, -22_000)).toBe("(22,000)");
  });
});

describe("formatLineValueShort", () => {
  it("headlines an amount in K and M, a loss in brackets", () => {
    expect(formatLineValueShort(FINANCIAL.line.revenue, 360_000)).toBe("360K");
    expect(formatLineValueShort(FINANCIAL.line.revenue, 1_234_567)).toBe("1.2M");
    expect(formatLineValueShort(FINANCIAL.line.ebitda, -22_000)).toBe("(22K)");
    expect(formatLineValueShort(FINANCIAL.line.cashBalance, 900)).toBe("900");
    expect(formatLineValueShort(FINANCIAL.line.revenue, null)).toBe("—");
  });

  it("writes a share in full", () => {
    expect(formatLineValueShort(FINANCIAL.line.grossMargin, 0.5)).toBe("50%");
  });
});

describe("summarizeGrowth", () => {
  const table = statementTable(
    FINANCIAL,
    [
      { id: "y25", year: 2025, quarter: 0, figures: Y2025 },
      { id: "y26", year: 2026, quarter: 0, figures: Y2026 },
    ],
    "YEAR",
  );
  const say = (key: FinancialLineKey) => summarizeGrowth(FINANCIAL.line[key], table);

  it("says an amount's move as a headline percentage, year on year", () => {
    expect(say("revenue")).toEqual({ text: "200% YoY", moved: 1, turned: false });
    expect(say("grossProfit")).toEqual({ text: "233% YoY", moved: 1, turned: false });
    expect(say("cashBalance")).toEqual({ text: "141% YoY", moved: 1, turned: false });
  });

  it("says a margin's move in percentage points, in full", () => {
    expect(say("grossMargin")).toEqual({ text: "5 percentage points", moved: 1, turned: false });
    expect(say("ebitdaMargin")).toEqual({ text: "28 percentage points", moved: 1, turned: false });
  });

  it("says a turn across zero in words, with the period", () => {
    expect(say("ebitda")).toEqual({ text: "Turned positive in 2026", moved: 1, turned: true });
    expect(say("netProfit")).toEqual({ text: "Turned profitable in 2026", moved: 1, turned: true });
  });

  it("keeps one decimal only while the figure is small", () => {
    const small = statementTable(
      FINANCIAL,
      [
        { id: "a", year: 2025, quarter: 0, figures: { ...Y2025, revenue: 100_000 } },
        { id: "b", year: 2026, quarter: 0, figures: { ...Y2025, revenue: 104_500 } },
      ],
      "YEAR",
    );
    expect(summarizeGrowth(FINANCIAL.line.revenue, small).text).toBe("4.5% YoY");

    // 45% → 46%: one point, said in the singular.
    const point = statementTable(
      FINANCIAL,
      [
        { id: "a", year: 2025, quarter: 0, figures: Y2025 },
        { id: "b", year: 2026, quarter: 0, figures: { ...Y2025, costOfRevenue: 64_800 } },
      ],
      "YEAR",
    );
    expect(summarizeGrowth(FINANCIAL.line.grossMargin, point)).toMatchObject({
      text: "1 percentage point",
      moved: 1,
    });
  });

  it("points down on a fall and says so quarter on quarter", () => {
    const fell = statementTable(
      FINANCIAL,
      [
        { id: "a", year: 2026, quarter: 1, figures: Y2026 },
        { id: "b", year: 2026, quarter: 2, figures: { ...Y2026, revenue: 288_000 } },
      ],
      "QUARTER",
    );
    expect(summarizeGrowth(FINANCIAL.line.revenue, fell)).toEqual({
      text: "20% QoQ",
      moved: -1,
      turned: false,
    });
  });

  it("says when there is nothing to compare with", () => {
    const first = statementTable(FINANCIAL, [{ id: "y26", year: 2026, quarter: 0, figures: Y2026 }], "YEAR");
    expect(summarizeGrowth(FINANCIAL.line.revenue, first)).toEqual({
      text: "First year reported",
      moved: null,
      turned: false,
    });

    const gap = statementTable(
      FINANCIAL,
      [
        { id: "a", year: 2025, quarter: 0, figures: { ...Y2025, totalAssets: null } },
        { id: "b", year: 2026, quarter: 0, figures: Y2026 },
      ],
      "YEAR",
    );
    expect(summarizeGrowth(FINANCIAL.line.totalAssets, gap).text).toBe("No 2025 figure to compare");
  });

  it("says no change rather than a signed zero", () => {
    const flat = statementTable(
      FINANCIAL,
      [
        { id: "a", year: 2025, quarter: 0, figures: Y2026 },
        { id: "b", year: 2026, quarter: 0, figures: Y2026 },
      ],
      "YEAR",
    );
    expect(summarizeGrowth(FINANCIAL.line.revenue, flat)).toEqual({
      text: "No change YoY",
      moved: 0,
      turned: false,
    });
  });
});

describe("parseFigure", () => {
  it("reads what a statement writes", () => {
    expect(parseFigure("120,000")).toEqual({ value: 120_000 });
    expect(parseFigure("(22,000)")).toEqual({ value: -22_000 });
    expect(parseFigure("-22000")).toEqual({ value: -22_000 });
    expect(parseFigure(" 1,234.56 ")).toEqual({ value: 1234.56 });
    expect(parseFigure("0")).toEqual({ value: 0 });
  });

  it("reads blank as not reported", () => {
    expect(parseFigure("")).toEqual({ value: null });
    expect(parseFigure("   ")).toEqual({ value: null });
  });

  it("refuses anything that isn't a number rather than reading it as zero", () => {
    expect(parseFigure("n/a")).toHaveProperty("error");
    expect(parseFigure("12k")).toHaveProperty("error");
    expect(parseFigure("1,2,3,")).toEqual({ value: 123 });
    expect(parseFigure("--5")).toHaveProperty("error");
  });

  it("insists on a whole number where asked", () => {
    expect(parseFigure("1,250", { integer: true })).toEqual({ value: 1250 });
    expect(parseFigure("12.5", { integer: true })).toHaveProperty("error");
    expect(parseFigure("", { integer: true })).toEqual({ value: null });
  });

  it("round-trips a stored figure back into the box", () => {
    expect(figureToText(-22_000)).toBe("-22000");
    expect(figureToText(null)).toBe("");
    expect(parseFigure(figureToText(1234.5))).toEqual({ value: 1234.5 });
  });
});
