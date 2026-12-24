// The performance report every portfolio company is read on.
//
// Seven figures are entered — the customer counts, transactions, what was
// spent acquiring customers, and how many markets the company is in — and four
// lines are worked out from them: customer growth and retention against the
// period before, the cost of acquiring a customer, and the revenue each
// customer brought in, which reads revenue off the financial statement for the
// same period so the two reports can't disagree about it.

import {
  defineStatement,
  ratio,
  type Figures,
  type StatementLine,
  type Values,
} from "@/lib/equity-statement";

export const PERFORMANCE_FIGURES = [
  "totalCustomers",
  "activeCustomers",
  "payingCustomers",
  "newCustomers",
  "transactions",
  "acquisitionSpend",
  "activeMarkets",
] as const;

export type PerformanceFigureKey = (typeof PERFORMANCE_FIGURES)[number];

export type PerformanceLineKey =
  | PerformanceFigureKey
  | "customerGrowth"
  | "customerRetention"
  | "cac"
  | "arpc";

export type PerformanceFigures = Figures<PerformanceFigureKey>;
export type PerformanceValues = Values<PerformanceLineKey>;

const LINES: readonly StatementLine<PerformanceLineKey>[] = [
  {
    key: "totalCustomers",
    label: "Total Customers",
    kind: "count",
    hint: "The customer base at the end of the period — current customers, not everyone who ever signed up",
  },
  {
    key: "activeCustomers",
    label: "Active Customers",
    kind: "count",
    hint: "Used the product during the period",
  },
  {
    key: "payingCustomers",
    label: "Paying Customers",
    kind: "count",
    hint: "Paid at least once during the period",
  },
  {
    key: "newCustomers",
    label: "New Customers",
    kind: "count",
    hint: "Gained during the period",
  },
  {
    key: "customerGrowth",
    label: "Customer Growth",
    kind: "percent",
    formula: "Total Customers against the period before",
  },
  {
    key: "customerRetention",
    label: "Customer Retention",
    kind: "percent",
    formula: "(Total Customers − New Customers) ÷ Total Customers the period before",
  },
  {
    key: "transactions",
    label: "Total Transactions",
    kind: "count",
    hint: "Orders or payments completed during the period",
  },
  {
    key: "acquisitionSpend",
    label: "Customer Acquisition Spend",
    kind: "money",
    hint: "Sales and marketing spend for the period — what CAC is worked out from",
  },
  {
    key: "cac",
    label: "Customer Acquisition Cost (CAC)",
    kind: "money",
    formula: "Customer Acquisition Spend ÷ New Customers",
  },
  {
    key: "arpc",
    label: "Average Revenue per Customer (ARPC)",
    kind: "money",
    formula: "Revenue from the financial report for the same period ÷ Total Customers",
  },
  {
    key: "activeMarkets",
    label: "Active Markets",
    kind: "count",
    hint: "Countries or cities the company sells in at the end of the period",
  },
];

/**
 * Growth and retention both stand on the period before, and read blank
 * without it — a first report has nothing to grow from. Retention is the
 * classic reading: of the customers there at the start, how many were still
 * there at the end, with the newcomers taken out so they don't count as kept.
 */
export const PERFORMANCE = defineStatement<PerformanceFigureKey, PerformanceLineKey>({
  figures: PERFORMANCE_FIGURES,
  lines: LINES,
  compute(figures, context) {
    const startingCustomers = context.previous?.totalCustomers ?? null;
    const gained =
      figures.totalCustomers == null || startingCustomers == null
        ? null
        : figures.totalCustomers - startingCustomers;
    const kept =
      figures.totalCustomers == null || figures.newCustomers == null
        ? null
        : figures.totalCustomers - figures.newCustomers;

    return {
      totalCustomers: figures.totalCustomers,
      activeCustomers: figures.activeCustomers,
      payingCustomers: figures.payingCustomers,
      newCustomers: figures.newCustomers,
      customerGrowth: ratio(gained, startingCustomers),
      customerRetention: ratio(kept, startingCustomers),
      transactions: figures.transactions,
      acquisitionSpend: figures.acquisitionSpend,
      cac: ratio(figures.acquisitionSpend, figures.newCustomers),
      arpc: ratio(context.revenue, figures.totalCustomers),
      activeMarkets: figures.activeMarkets,
    };
  },
});

/** The customer counts, the lines worth drawing together on one axis. */
export const PERFORMANCE_CHART_LINES: PerformanceLineKey[] = [
  "totalCustomers",
  "activeCustomers",
  "payingCustomers",
  "newCustomers",
];
