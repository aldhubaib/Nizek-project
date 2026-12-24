// The two period reports a portfolio company files — the financial statement
// and the performance report — described once each, so the section on the
// portfolio page, the cross-portfolio view and the pitch can draw either from
// the same components. What differs between them is here; how a report is
// entered, tabled and charted is not.

import { Activity, BarChart3, type LucideIcon } from "lucide-react";
import {
  samePeriod,
  type Figures,
  type Period,
  type PeriodType,
  type RevenueLookup,
  type StatementDefinition,
} from "@/lib/equity-statement";
import {
  FINANCIAL,
  type FinancialFigureKey,
  type FinancialLineKey,
} from "@/lib/equity-financial-statement";
import {
  PERFORMANCE,
  PERFORMANCE_CHART_LINES,
  type PerformanceFigureKey,
  type PerformanceLineKey,
} from "@/lib/equity-performance-statement";
import {
  deleteEquityFinancialStatement,
  deleteEquityPerformanceReport,
  saveEquityFinancialStatement,
  saveEquityPerformanceReport,
  type EquityPortfolioDTO,
  type ReportDocumentInput,
} from "@/actions/equity";

/** One filed report, as either kind comes off the portfolio. */
export type Report<F extends string> = Period & {
  id: string;
  /** Only a financial statement carries this. */
  audited?: boolean;
  figures: Figures<F>;
  notes: string | null;
  updatedAt: string;
  documents: {
    id: string;
    filename: string;
    url: string;
    fileSize: number | null;
    mimeType: string | null;
    order: number;
  }[];
};

/** What the form sends to be filed. */
export type ReportInput<F extends string> = Period & {
  audited: boolean;
  figures: Figures<F>;
  notes: string;
  documents: ReportDocumentInput[];
};

/**
 * One headline tile in the pitch: a line's latest figure with how it moved.
 *
 * Which way is good is the tile's to say, because the tile colours the move
 * and the table deliberately doesn't: green for a rise is right on revenue
 * and a lie on a cost. Lines where neither way is simply good are left off.
 */
export interface ReportTile<L extends string> {
  key: L;
  /** Instead of the line's label; per period kind where the kind matters. */
  label?: string | Partial<Record<PeriodType, string>>;
  /** Default "up". */
  goodWhen?: "up" | "down";
}

export interface ReportKind<F extends string, L extends string> {
  id: "financials" | "performance";
  title: string;
  icon: LucideIcon;
  definition: StatementDefinition<F, L>;
  /** Whether a report of this kind can be marked audited. */
  audited: boolean;

  /** Under the section heading on the portfolio page. */
  description: string;
  /** Under the table, wherever it's drawn: how the worked-out lines are read. */
  footnote: string;
  /** Under the worked-out panel on the form. */
  formHint: string;
  /** The empty state across the portfolio. */
  nothingYet: string;

  /** The headline tiles above the table in the pitch, in reading order. */
  tiles: ReportTile<L>[];
  /**
   * Lines drawn together on one axis in the pitch, if any share an axis
   * well enough to be worth it.
   */
  chart?: { lines: L[]; title: string; note: string };

  /** The line the cross-portfolio table is ordered by, biggest first. */
  sortBy: L;
  /** The line the companies are ranked on, and how the ranking is captioned. */
  rankBy: { key: L; label: string };

  reportsOf(portfolio: EquityPortfolioDTO): Report<F>[];
  /** Where a period's revenue is read from, for the lines that stand on it. */
  revenueFor(portfolio: EquityPortfolioDTO): RevenueLookup | undefined;

  save(portfolioId: string, reportId: string | null, input: ReportInput<F>): Promise<{ id: string }>;
  remove(reportId: string, confirmName: string): Promise<void>;
}

export const FINANCIAL_KIND: ReportKind<FinancialFigureKey, FinancialLineKey> = {
  id: "financials",
  title: "Financials",
  icon: BarChart3,
  definition: FINANCIAL,
  audited: true,

  description:
    "The company's P&L, cash and assets by year or by quarter, from the six figures the founders report. Gross profit, EBITDA and the margins are worked out here, so they always agree with the figures they stand on.",
  footnote:
    "Gross profit is revenue less cost of revenue; EBITDA is gross profit less operating expenses; each margin is its line as a share of revenue. A loss is shown in brackets.",
  formHint: "A loss is typed as a minus or in brackets: -22000 or (22,000).",
  nothingYet:
    "No financial reports on any project yet. Add one on a portfolio and it will show up here.",

  // Up is good on all six; costs and total assets, where it isn't simply, stay
  // in the table. No chart: eight amounts on one axis flattened all but the
  // largest and said less than the tiles do.
  tiles: [
    { key: "revenue", label: { YEAR: "Annual Revenue", QUARTER: "Quarterly Revenue" } },
    { key: "grossProfit" },
    { key: "grossMargin" },
    { key: "ebitda" },
    { key: "netProfit", label: "Net Profit" },
    { key: "cashBalance" },
  ],

  sortBy: "revenue",
  rankBy: { key: "netMargin", label: "net profit margin" },

  reportsOf: (portfolio) => portfolio.financialStatements,
  revenueFor: () => undefined,

  save: (portfolioId, reportId, input) =>
    saveEquityFinancialStatement(portfolioId, reportId, input),
  remove: deleteEquityFinancialStatement,
};

export const PERFORMANCE_KIND: ReportKind<PerformanceFigureKey, PerformanceLineKey> = {
  id: "performance",
  title: "Performance",
  icon: Activity,
  definition: PERFORMANCE,
  audited: false,

  description:
    "How the company is doing with customers, by year or by quarter, from the seven figures the founders report. Customer growth and retention are read against the period before; CAC from the acquisition spend; ARPC from the revenue on the financial report for the same period.",
  footnote:
    "Customer growth is the change in total customers against the period before; retention is the customers kept from that period, newcomers taken out. CAC is acquisition spend per new customer; ARPC is the period's revenue from the financial report per customer.",
  formHint:
    "Growth and retention read off the report for the period before, and ARPC off the financial report for the same period. They stay blank until those exist.",
  nothingYet:
    "No performance reports on any project yet. Add one on a portfolio and it will show up here.",

  tiles: [
    { key: "totalCustomers" },
    { key: "payingCustomers" },
    { key: "customerRetention" },
    { key: "arpc", label: "Revenue per Customer" },
    { key: "cac", label: "Acquisition Cost (CAC)", goodWhen: "down" },
    { key: "activeMarkets" },
  ],
  // The four counts share an axis well — same unit, same order of size.
  chart: {
    lines: PERFORMANCE_CHART_LINES,
    title: "Customers",
    note: "The customer counts across every period reported, on one axis: the base at the end of each period, how many of it were active and paying, and how many were new. Click a name below the chart to take it off.",
  },

  sortBy: "totalCustomers",
  rankBy: { key: "customerGrowth", label: "customer growth" },

  reportsOf: (portfolio) => portfolio.performanceReports,
  revenueFor: (portfolio) => (period) =>
    portfolio.financialStatements.find((s) => samePeriod(s, period))?.figures.revenue ?? null,

  save: (portfolioId, reportId, input) =>
    saveEquityPerformanceReport(portfolioId, reportId, input),
  remove: deleteEquityPerformanceReport,
};
