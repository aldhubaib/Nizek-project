import { describe, it, expect } from "vitest";
import {
  NO_CONTEXT,
  formatGrowth,
  formatLineValue,
  statementTable,
  sumFigures,
} from "@/lib/equity-statement";
import {
  PERFORMANCE,
  PERFORMANCE_CHART_LINES,
  type PerformanceFigures,
} from "@/lib/equity-performance-statement";

const Y2025: PerformanceFigures = {
  totalCustomers: 1_000,
  activeCustomers: 700,
  payingCustomers: 400,
  newCustomers: 600,
  transactions: 9_000,
  acquisitionSpend: 30_000,
  activeMarkets: 2,
};
const Y2026: PerformanceFigures = {
  totalCustomers: 1_500,
  activeCustomers: 1_200,
  payingCustomers: 900,
  newCustomers: 700,
  transactions: 20_000,
  acquisitionSpend: 28_000,
  activeMarkets: 3,
};

describe("the performance lines", () => {
  it("read in the order of the standard list", () => {
    expect(PERFORMANCE.lines.map((l) => l.label)).toEqual([
      "Total Customers",
      "Active Customers",
      "Paying Customers",
      "New Customers",
      "Customer Growth",
      "Customer Retention",
      "Total Transactions",
      "Customer Acquisition Spend",
      "Customer Acquisition Cost (CAC)",
      "Average Revenue per Customer (ARPC)",
      "Active Markets",
    ]);
  });

  it("are counts, apart from the money and the shares", () => {
    const kinds = Object.fromEntries(PERFORMANCE.lines.map((l) => [l.key, l.kind]));
    expect(kinds).toEqual({
      totalCustomers: "count",
      activeCustomers: "count",
      payingCustomers: "count",
      newCustomers: "count",
      customerGrowth: "percent",
      customerRetention: "percent",
      transactions: "count",
      acquisitionSpend: "money",
      cac: "money",
      arpc: "money",
      activeMarkets: "count",
    });
  });

  it("say how every worked-out line is worked out", () => {
    const worked = PERFORMANCE.lines.filter((l) => l.formula).map((l) => l.key);
    expect(worked).toEqual(["customerGrowth", "customerRetention", "cac", "arpc"]);
  });

  it("chart the four customer counts together", () => {
    expect(PERFORMANCE_CHART_LINES).toEqual([
      "totalCustomers",
      "activeCustomers",
      "payingCustomers",
      "newCustomers",
    ]);
  });
});

describe("the performance report", () => {
  it("works CAC out from the spend and the newcomers", () => {
    const values = PERFORMANCE.compute(Y2026, NO_CONTEXT);
    expect(values.cac).toBe(40);
    expect(formatLineValue(PERFORMANCE.line.cac, values.cac)).toBe("40");
  });

  it("reads growth and retention off the period before", () => {
    const values = PERFORMANCE.compute(Y2026, { previous: Y2025, revenue: null });
    // 1,000 → 1,500
    expect(values.customerGrowth).toBeCloseTo(0.5);
    // (1,500 − 700 new) of the 1,000 that were there = 800 kept
    expect(values.customerRetention).toBeCloseTo(0.8);
  });

  it("leaves growth and retention blank for a first report", () => {
    const values = PERFORMANCE.compute(Y2026, NO_CONTEXT);
    expect(values.customerGrowth).toBeNull();
    expect(values.customerRetention).toBeNull();
  });

  it("reads ARPC off the revenue for the same period", () => {
    const values = PERFORMANCE.compute(Y2026, { previous: null, revenue: 360_000 });
    expect(values.arpc).toBe(240);
    expect(PERFORMANCE.compute(Y2026, NO_CONTEXT).arpc).toBeNull();
  });

  it("leaves a worked-out line blank when a figure under it is", () => {
    const values = PERFORMANCE.compute(
      { ...Y2026, newCustomers: null },
      { previous: Y2025, revenue: 360_000 },
    );
    expect(values.cac).toBeNull();
    expect(values.customerRetention).toBeNull();
    // Growth and ARPC don't stand on new customers, so they still read.
    expect(values.customerGrowth).toBeCloseTo(0.5);
    expect(values.arpc).toBe(240);
  });

  it("has no ratio against nothing", () => {
    const values = PERFORMANCE.compute(
      { ...Y2026, newCustomers: 0, totalCustomers: 0 },
      { previous: { ...Y2025, totalCustomers: 0 }, revenue: 360_000 },
    );
    expect(values.cac).toBeNull();
    expect(values.arpc).toBeNull();
    expect(values.customerGrowth).toBeNull();
    expect(values.customerRetention).toBeNull();
  });

  it("passes the counts straight through", () => {
    const values = PERFORMANCE.compute(Y2025, NO_CONTEXT);
    expect(values.totalCustomers).toBe(1_000);
    expect(values.transactions).toBe(9_000);
    expect(values.activeMarkets).toBe(2);
  });
});

describe("a set of performance reports", () => {
  const reports = [
    { id: "y26", year: 2026, quarter: 0, figures: Y2026 },
    { id: "y25", year: 2025, quarter: 0, figures: Y2025 },
  ];
  const revenue = (p: { year: number; quarter: number }) =>
    p.quarter !== 0 ? null : p.year === 2026 ? 360_000 : p.year === 2025 ? 120_000 : null;

  it("gives each year its own period before and its own revenue", () => {
    const table = statementTable(PERFORMANCE, reports, "YEAR", revenue);
    const [y25, y26] = table.columns;
    expect(y25.values.customerGrowth).toBeNull();
    expect(y25.values.arpc).toBe(120);
    expect(y26.values.customerGrowth).toBeCloseTo(0.5);
    expect(y26.values.customerRetention).toBeCloseTo(0.8);
    expect(y26.values.arpc).toBe(240);
  });

  it("reads growth between the last two as counts, money and points", () => {
    const table = statementTable(PERFORMANCE, reports, "YEAR", revenue);
    const growth = table.growth!.byLine;
    expect(formatGrowth(growth.totalCustomers)).toBe("+50%");
    expect(formatGrowth(growth.transactions)).toBe("+122.2%");
    expect(formatGrowth(growth.cac)).toBe("-20%");
    expect(formatGrowth(growth.arpc)).toBe("+100%");
    expect(formatGrowth(growth.activeMarkets)).toBe("+50%");
    // Nothing to compare the first year's blank growth with.
    expect(growth.customerGrowth).toBeNull();
  });

  it("adds companies up count by count for a portfolio total", () => {
    const total = sumFigures(PERFORMANCE, [Y2025, Y2026]);
    expect(total.totalCustomers).toBe(2_500);
    expect(total.acquisitionSpend).toBe(58_000);
    expect(total.activeMarkets).toBe(5);
  });
});
