// The financial statement every portfolio company is read on.
//
// Six figures are entered — revenue, cost of revenue, operating expenses, net
// profit, cash and total assets — and the other five are worked out here every
// time they're read, so they can't drift from the figures they stand on.
//
// A statement is for one period. Years and quarters are kept as entered and
// never combined — a year is not the sum of its quarters when cash and assets
// are balances at a point in time, so adding quarters up would quietly invent a
// figure nobody reported.

import {
  defineStatement,
  minus,
  ratio,
  type Figures,
  type StatementLine,
  type Values,
} from "@/lib/equity-statement";

export const FINANCIAL_FIGURES = [
  "revenue",
  "costOfRevenue",
  "operatingExpenses",
  "netProfit",
  "cashBalance",
  "totalAssets",
] as const;

export type FinancialFigureKey = (typeof FINANCIAL_FIGURES)[number];

export type FinancialLineKey =
  | FinancialFigureKey
  | "grossProfit"
  | "grossMargin"
  | "ebitda"
  | "ebitdaMargin"
  | "netMargin";

export type FinancialFigures = Figures<FinancialFigureKey>;
export type FinancialValues = Values<FinancialLineKey>;

const LINES: readonly StatementLine<FinancialLineKey>[] = [
  { key: "revenue", label: "Revenue", kind: "money", hint: "Sales for the period" },
  {
    key: "costOfRevenue",
    label: "Cost of Revenue",
    kind: "money",
    hint: "What it cost to deliver those sales",
  },
  {
    key: "grossProfit",
    label: "Gross Profit",
    kind: "money",
    formula: "Revenue − Cost of Revenue",
    turned: { positive: "Turned positive", negative: "Turned negative" },
  },
  {
    key: "grossMargin",
    label: "Gross Margin",
    kind: "percent",
    formula: "Gross Profit ÷ Revenue",
  },
  {
    key: "operatingExpenses",
    label: "Operating Expenses (excl. D&A)",
    kind: "money",
    hint: "Salaries, rent, marketing and the rest — without depreciation and amortisation",
  },
  {
    key: "ebitda",
    label: "EBITDA",
    kind: "money",
    formula: "Gross Profit − Operating Expenses",
    turned: { positive: "Turned positive", negative: "Turned negative" },
  },
  {
    key: "ebitdaMargin",
    label: "EBITDA Margin",
    kind: "percent",
    formula: "EBITDA ÷ Revenue",
  },
  {
    key: "netProfit",
    label: "Net Profit / Loss",
    kind: "money",
    hint: "After everything, including interest, tax, depreciation and amortisation. A loss is negative.",
    turned: { positive: "Turned profitable", negative: "Turned loss-making" },
  },
  {
    key: "netMargin",
    label: "Net Profit Margin",
    kind: "percent",
    formula: "Net Profit ÷ Revenue",
  },
  {
    key: "cashBalance",
    label: "Cash Balance",
    kind: "money",
    hint: "In the bank at the end of the period",
  },
  {
    key: "totalAssets",
    label: "Total Assets",
    kind: "money",
    hint: "Everything the company owns at the end of the period",
  },
];

/**
 * A worked-out line is null as soon as anything under it is: gross profit
 * without a cost of revenue would be a guess, and a guess in a financial table
 * reads as a fact. Nothing here stands on another period or on anything
 * outside the statement, so the context goes unused.
 */
export const FINANCIAL = defineStatement<FinancialFigureKey, FinancialLineKey>({
  figures: FINANCIAL_FIGURES,
  lines: LINES,
  compute(figures) {
    const grossProfit = minus(figures.revenue, figures.costOfRevenue);
    const ebitda = minus(grossProfit, figures.operatingExpenses);
    return {
      revenue: figures.revenue,
      costOfRevenue: figures.costOfRevenue,
      grossProfit,
      grossMargin: ratio(grossProfit, figures.revenue),
      operatingExpenses: figures.operatingExpenses,
      ebitda,
      ebitdaMargin: ratio(ebitda, figures.revenue),
      netProfit: figures.netProfit,
      netMargin: ratio(figures.netProfit, figures.revenue),
      cashBalance: figures.cashBalance,
      totalAssets: figures.totalAssets,
    };
  },
});
