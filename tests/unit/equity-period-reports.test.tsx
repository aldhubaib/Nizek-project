// @vitest-environment jsdom

// The period-report section and the cross-portfolio view, drawn for both kinds
// of report, read back off the DOM: the right lines, the right figures, the
// worked-out ones worked out, and the growth column in words where it should be.

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/actions/equity", () => ({
  saveEquityFinancialStatement: vi.fn(),
  deleteEquityFinancialStatement: vi.fn(),
  saveEquityPerformanceReport: vi.fn(),
  deleteEquityPerformanceReport: vi.fn(),
}));

// The charts draw on a canvas jsdom doesn't have; the table behind them is
// what's under test.
vi.mock("@/components/equity/pitch-charts", () => ({
  SERIES: ["#111", "#222", "#333"],
  SeriesArea: () => React.createElement("div", { "data-testid": "series-area" }),
}));

// The pitch pulls in galleries and portals the deck section doesn't need.
vi.mock("@/components/equity/photo-gallery", () => ({ PhotoGallery: () => null }));
vi.mock("@/components/equity/traction-views", () => ({
  TractionCount: () => null,
  TractionTimeline: () => null,
}));

import { PeriodReportSection } from "@/components/equity/period-report-section";
import { CrossProjectStatements } from "@/components/equity/cross-project-statements";
import { PeriodReportDeck } from "@/components/equity/portfolio-pitch";
import { FINANCIAL_KIND, PERFORMANCE_KIND } from "@/components/equity/report-kinds";
import type { EquityPortfolioDTO } from "@/actions/equity";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

type Financial = EquityPortfolioDTO["financialStatements"][number];
type Performance = EquityPortfolioDTO["performanceReports"][number];

const DOC = {
  id: "doc-1",
  filename: "FY2026 accounts.pdf",
  url: "https://files.example/fy2026.pdf",
  fileSize: 120_000,
  mimeType: "application/pdf",
  order: 1,
};

function financial(
  year: number,
  figures: Financial["figures"],
  extra: Partial<Financial> = {},
): Financial {
  return {
    id: `fin-${year}-${extra.quarter ?? 0}`,
    year,
    quarter: 0,
    audited: false,
    figures,
    notes: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    documents: [],
    ...extra,
  };
}

function performance(
  year: number,
  figures: Performance["figures"],
  extra: Partial<Performance> = {},
): Performance {
  return {
    id: `perf-${year}-${extra.quarter ?? 0}`,
    year,
    quarter: 0,
    figures,
    markets: [],
    notes: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    documents: [],
    ...extra,
  };
}

const FIN_2025: Financial["figures"] = {
  revenue: 120_000,
  costOfRevenue: 66_000,
  operatingExpenses: 76_000,
  netProfit: -26_000,
  cashBalance: 51_000,
  totalAssets: 82_000,
};
const FIN_2026: Financial["figures"] = {
  revenue: 360_000,
  costOfRevenue: 180_000,
  operatingExpenses: 145_000,
  netProfit: 27_000,
  cashBalance: 123_000,
  totalAssets: 201_000,
};
const PERF_2025: Performance["figures"] = {
  totalCustomers: 1_000,
  activeCustomers: 700,
  payingCustomers: 400,
  newCustomers: 600,
  transactions: 9_000,
  acquisitionSpend: 30_000,
  activeMarkets: 2,
};
const PERF_2026: Performance["figures"] = {
  totalCustomers: 1_500,
  activeCustomers: 1_200,
  payingCustomers: 900,
  newCustomers: 700,
  transactions: 20_000,
  acquisitionSpend: 28_000,
  activeMarkets: 3,
};

function portfolio(
  id: string,
  name: string,
  currency: string,
  financialStatements: Financial[],
  performanceReports: Performance[],
): EquityPortfolioDTO {
  return {
    id,
    valuationCurrency: currency,
    project: { id: `project-${id}`, name, logoUrl: null, description: null },
    financialStatements,
    performanceReports,
  } as unknown as EquityPortfolioDTO;
}

// ── Mounting ────────────────────────────────────────────────────────────────

let roots: { root: Root; host: HTMLElement }[] = [];

function mount(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(element));
  roots.push({ root, host });
  return host;
}

function text(host: HTMLElement) {
  return host.textContent ?? "";
}

/** The section starts folded; its heading is the button that opens it. */
function open(host: HTMLElement) {
  const heading = host.querySelector<HTMLButtonElement>("button[aria-expanded]");
  if (!heading) throw new Error("no heading to open");
  act(() => heading.click());
}

function rows(host: HTMLElement) {
  return [...host.querySelectorAll("tbody tr")].map((tr) =>
    [...tr.querySelectorAll("th, td")].map((cell) => cell.textContent?.trim() ?? ""),
  );
}

function row(host: HTMLElement, label: string) {
  const found = rows(host).find((cells) => cells[0].startsWith(label));
  if (!found) throw new Error(`no row "${label}" in ${JSON.stringify(rows(host).map((r) => r[0]))}`);
  return found;
}

afterEach(() => {
  for (const { root, host } of roots) {
    act(() => root.unmount());
    host.remove();
  }
  roots = [];
});

// ── The section, financial kind ─────────────────────────────────────────────

describe("PeriodReportSection · Financials", () => {
  const p = portfolio(
    "p1",
    "Acme",
    "KWD",
    [
      financial(2026, FIN_2026, { id: "y26", audited: true, documents: [DOC] }),
      financial(2025, FIN_2025, { id: "y25" }),
    ],
    [],
  );

  it("draws the statement with the worked-out lines and growth in words", () => {
    const host = mount(
      <PeriodReportSection kind={FINANCIAL_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);

    expect(text(host)).toContain("Figures in KWD");
    expect(row(host, "Revenue")).toEqual(["Revenue", "120,000", "360,000", "+200%"]);
    expect(row(host, "Gross Profit")).toEqual(["Gross Profit", "54,000", "180,000", "+233.3%"]);
    expect(row(host, "Gross Margin")).toEqual(["Gross Margin", "45%", "50%", "+5 pp"]);
    expect(row(host, "EBITDA")).toEqual(["EBITDA", "(22,000)", "35,000", "Turned positive"]);
    expect(row(host, "Net Profit / Loss")).toEqual([
      "Net Profit / Loss",
      "(26,000)",
      "27,000",
      "Turned profitable",
    ]);
    expect(row(host, "Net Profit Margin")).toEqual(["Net Profit Margin", "-21.7%", "7.5%", "+29.2 pp"]);
  });

  it("marks the audited year and says what the growth column compares", () => {
    const host = mount(
      <PeriodReportSection kind={FINANCIAL_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);
    expect(text(host)).toContain("audited");
    expect(text(host)).toContain("YoY growth compares 2026 with 2025; percentages move in percentage points.");
  });

  it("lists the reports newest first with their badge, figures and documents", () => {
    const host = mount(
      <PeriodReportSection kind={FINANCIAL_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);
    const body = text(host);
    expect(body.indexOf("2026 report")).toBeLessThan(body.indexOf("2025 report"));
    expect(body).toContain("Audited");
    expect(body).toContain("Unaudited");
    expect(body).toContain("All 6 figures · 1 document");
  });

  it("says when the shown kind has nothing yet", () => {
    const quarterly = portfolio("p2", "Acme", "KWD", [financial(2026, FIN_2026, { quarter: 3 })], []);
    const host = mount(
      <PeriodReportSection kind={FINANCIAL_KIND} portfolio={quarterly} currency="KWD" />,
    );
    open(host);
    // Opens on quarters, the only kind reported.
    expect(text(host)).toContain("Q3 2026");
    const yearly = host.querySelector<HTMLButtonElement>('[role="tab"]');
    act(() => yearly!.click());
    expect(text(host)).toContain("No yearly reports yet — the quarterly ones are under the other tab.");
  });
});

// ── The section, performance kind ───────────────────────────────────────────

describe("PeriodReportSection · Performance", () => {
  const p = portfolio(
    "p1",
    "Acme",
    "KWD",
    [financial(2026, FIN_2026), financial(2025, FIN_2025)],
    [performance(2026, PERF_2026, { documents: [DOC] }), performance(2025, PERF_2025)],
  );

  it("draws counts as counts and says the currency only on the money lines", () => {
    const host = mount(
      <PeriodReportSection kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);

    expect(text(host)).not.toContain("Figures in KWD");
    expect(row(host, "Total Customers")).toEqual(["Total Customers", "1,000", "1,500", "+50%"]);
    expect(row(host, "Total Transactions")).toEqual(["Total Transactions", "9,000", "20,000", "+122.2%"]);
    expect(row(host, "Customer Acquisition Spend")[0]).toBe("Customer Acquisition SpendKWD");
    expect(row(host, "Active Markets")).toEqual(["Active Markets", "2", "3", "+50%"]);
  });

  it("works growth and retention out against the year before, and ARPC off the financial report", () => {
    const host = mount(
      <PeriodReportSection kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);

    // 2025 is the first report: nothing before it to grow from.
    expect(row(host, "Customer Growth")).toEqual(["Customer Growth", "—", "50%", "—"]);
    expect(row(host, "Customer Retention")).toEqual(["Customer Retention", "—", "80%", "—"]);
    expect(row(host, "Customer Acquisition Cost")).toEqual([
      "Customer Acquisition Cost (CAC)KWD",
      "50",
      "40",
      "-20%",
    ]);
    // 120,000 ÷ 1,000 and 360,000 ÷ 1,500.
    expect(row(host, "Average Revenue per Customer")).toEqual([
      "Average Revenue per Customer (ARPC)KWD",
      "120",
      "240",
      "+100%",
    ]);
  });

  it("has no audited badge, and counts the seven figures", () => {
    const host = mount(
      <PeriodReportSection kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);
    const body = text(host);
    expect(body).not.toContain("Unaudited");
    expect(body).toContain("All 7 figures · 1 document");
    expect(body).toContain("Performance");
  });

  it("offers whole-number boxes for the counts on the form, and a picker for the markets", () => {
    const host = mount(
      <PeriodReportSection kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />,
    );
    open(host);
    const add = host.querySelector<HTMLButtonElement>('button[aria-label="Add report"]');
    act(() => add!.click());

    const customers = host.querySelector<HTMLInputElement>("#figure-performance-totalCustomers");
    const spend = host.querySelector<HTMLInputElement>("#figure-performance-acquisitionSpend");
    expect(customers?.getAttribute("inputmode")).toBe("numeric");
    expect(spend?.getAttribute("inputmode")).toBe("decimal");
    expect(host.querySelector('input[type="checkbox"]')).toBeNull();
    expect(text(host)).toContain("They stay blank until those exist.");

    // Active Markets is picked, not typed: the box is a dropdown, and the
    // hint says how a region counts.
    const markets = host.querySelector<HTMLElement>("#figure-performance-activeMarkets");
    expect(markets?.tagName).toBe("BUTTON");
    expect(markets?.textContent).toContain("Pick countries, or a region such as the GCC");
    expect(text(host)).toContain("which counts as each of its countries");
  });

  it("names the picked markets on the report's line", () => {
    const picked = portfolio(
      "p4",
      "Acme",
      "KWD",
      [],
      [performance(2026, { ...PERF_2026, activeMarkets: 7 }, { markets: ["GCC", "EG"] })],
    );
    const host = mount(
      <PeriodReportSection kind={PERFORMANCE_KIND} portfolio={picked} currency="KWD" />,
    );
    open(host);
    // The table reads the count; the report's own line, opened, names the markets.
    expect(row(host, "Active Markets")).toEqual(["Active Markets", "7"]);
    const line = host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")[1];
    act(() => line.click());
    const body = text(host);
    expect(body).toContain("GCC");
    expect(body).toContain("Egypt");
    expect(host.querySelector('[title^="Gulf Cooperation Council · 6 countries"]')).not.toBeNull();
  });
});

// ── Across the portfolio ────────────────────────────────────────────────────

describe("CrossProjectStatements · Financials", () => {
  it("adds the companies up in one currency and ranks them by net margin", () => {
    const host = mount(
      <CrossProjectStatements
        kind={FINANCIAL_KIND}
        portfolios={[
          portfolio("a", "Acme", "KWD", [financial(2026, FIN_2026)], []),
          portfolio("b", "Bolt", "KWD", [financial(2026, FIN_2025)], []),
        ]}
      />,
    );
    const body = text(host);
    expect(row(host, "Portfolio")).toContain("480,000");
    expect(row(host, "Portfolio")).toContain("1,000");
    expect(body).toContain("Ranked by net profit margin · 2026");
    expect(body).toContain("The portfolio row adds the companies up in KWD.");
  });

  it("has no total across currencies", () => {
    const host = mount(
      <CrossProjectStatements
        kind={FINANCIAL_KIND}
        portfolios={[
          portfolio("a", "Acme", "KWD", [financial(2026, FIN_2026)], []),
          portfolio("b", "Bolt", "USD", [financial(2026, FIN_2025)], []),
        ]}
      />,
    );
    expect(rows(host).some((r) => r[0] === "Portfolio")).toBe(false);
    expect(text(host)).toContain("so there is no portfolio total");
  });
});

describe("CrossProjectStatements · Performance", () => {
  it("adds the counts up across currencies and leaves the money lines out", () => {
    const host = mount(
      <CrossProjectStatements
        kind={PERFORMANCE_KIND}
        portfolios={[
          portfolio("a", "Acme", "KWD", [], [performance(2026, PERF_2026)]),
          portfolio("b", "Bolt", "USD", [], [performance(2026, PERF_2025)]),
        ]}
      />,
    );
    const total = row(host, "Portfolio");
    // Total Customers 1,500 + 1,000; Active Markets 3 + 2.
    expect(total).toContain("2,500");
    expect(total).toContain("5");
    const lines = PERFORMANCE_KIND.definition.lines.map((l) => l.label);
    const spend = total[lines.indexOf("Customer Acquisition Spend") + 1];
    const cac = total[lines.indexOf("Customer Acquisition Cost (CAC)") + 1];
    expect(spend).toBe("—");
    expect(cac).toBe("—");
    expect(text(host)).toContain("the money lines are left out of the portfolio row");
    expect(text(host)).toContain("The portfolio row adds the counts up.");
    expect(text(host)).not.toContain("counts each country once");
  });

  it("counts a country once across the companies when every report names its markets", () => {
    const host = mount(
      <CrossProjectStatements
        kind={PERFORMANCE_KIND}
        portfolios={[
          portfolio(
            "a",
            "Acme",
            "KWD",
            [],
            [
              performance(2026, PERF_2026, { markets: ["KW", "SA", "AE"] }),
              performance(2025, PERF_2025, { markets: ["KW", "SA"] }),
            ],
          ),
          portfolio(
            "b",
            "Bolt",
            "KWD",
            [],
            [
              performance(2026, { ...PERF_2025, activeMarkets: 2 }, { markets: ["KW", "EG"] }),
              performance(2025, { ...PERF_2025, activeMarkets: 1 }, { markets: ["KW"] }),
            ],
          ),
        ]}
      />,
    );
    const lines = PERFORMANCE_KIND.definition.lines.map((l) => l.label);
    const total = row(host, "Portfolio");
    // Kuwait, Saudi Arabia, the Emirates and Egypt: four between them, not 3 + 2.
    expect(total[lines.indexOf("Active Markets") + 1]).toBe("4");
    expect(text(host)).toContain(
      "Active Markets counts each country once across the companies, not once per company.",
    );
    // The trend is still drawn per company from each one's own count.
    expect(row(host, "Acme")[lines.indexOf("Active Markets") + 1]).toBe("3");
    expect(row(host, "Bolt")[lines.indexOf("Active Markets") + 1]).toBe("2");
  });

  it("ranks the companies by customer growth against their own year before", () => {
    const host = mount(
      <CrossProjectStatements
        kind={PERFORMANCE_KIND}
        portfolios={[
          portfolio(
            "a",
            "Acme",
            "KWD",
            [financial(2026, FIN_2026)],
            [performance(2026, PERF_2026), performance(2025, PERF_2025)],
          ),
          portfolio(
            "b",
            "Bolt",
            "KWD",
            [],
            [
              performance(2026, { ...PERF_2025, totalCustomers: 1_100 }),
              performance(2025, PERF_2025),
            ],
          ),
        ]}
      />,
    );
    const body = text(host);
    expect(body).toContain("Ranked by customer growth · 2026");
    // Acme grew 50%, Bolt 10%; Acme's ARPC reads off its financial report.
    expect(body.indexOf("Ranked by customer growth")).toBeLessThan(body.lastIndexOf("Acme"));
    expect(row(host, "Acme")).toContain("50%");
    expect(row(host, "Acme")).toContain("240");
    expect(row(host, "Bolt")).toContain("10%");
    // The portfolio total grows from the summed year before: 2,600 from 2,000.
    expect(row(host, "Portfolio")).toContain("30%");
  });
});

// ── In the pitch ────────────────────────────────────────────────────────────

/** A tile's label, headline and move, read off the deck. */
function tiles(host: HTMLElement) {
  return [...host.querySelectorAll(".grid > .app-card")].map((card) => {
    const [label, value, move] = [...card.querySelectorAll("p")].map((p) => p.textContent?.trim() ?? "");
    return { label, value, move, good: card.querySelector(".text-success") != null, bad: card.querySelector(".text-destructive") != null };
  });
}

describe("PeriodReportDeck · Financials", () => {
  const p = portfolio(
    "p1",
    "Acme",
    "KWD",
    [financial(2026, FIN_2026, { id: "y26", audited: true, documents: [DOC] }), financial(2025, FIN_2025, { id: "y25" })],
    [],
  );

  it("headlines the latest year in six tiles, the way the mock-up reads", () => {
    const host = mount(<PeriodReportDeck kind={FINANCIAL_KIND} portfolio={p} currency="KWD" />);
    expect(text(host)).toContain("2026 at a glance · figures in KWD · change against 2025");
    expect(tiles(host)).toEqual([
      { label: "Annual Revenue", value: "360K", move: "200% YoY", good: true, bad: false },
      { label: "Gross Profit", value: "180K", move: "233% YoY", good: true, bad: false },
      { label: "Gross Margin", value: "50%", move: "5 percentage points", good: true, bad: false },
      { label: "EBITDA", value: "35K", move: "Turned positive in 2026", good: true, bad: false },
      { label: "Net Profit", value: "27K", move: "Turned profitable in 2026", good: true, bad: false },
      { label: "Cash Balance", value: "123K", move: "141% YoY", good: true, bad: false },
    ]);
  });

  it("keeps the table and drops the money-lines chart", () => {
    const host = mount(<PeriodReportDeck kind={FINANCIAL_KIND} portfolio={p} currency="KWD" />);
    expect(row(host, "Revenue")).toEqual(["Revenue", "120,000", "360,000", "+200%"]);
    expect(text(host)).not.toContain("The money lines");
    expect(host.querySelector('[data-testid="series-area"]')).toBeNull();
    expect(text(host)).toContain("Reported documents");
  });

  it("marks a fall in red and says when there is nothing to compare", () => {
    const fell = portfolio(
      "p2",
      "Acme",
      "KWD",
      [financial(2026, { ...FIN_2026, cashBalance: 100_000, totalAssets: null }), financial(2025, FIN_2026)],
      [],
    );
    const host = mount(<PeriodReportDeck kind={FINANCIAL_KIND} portfolio={fell} currency="KWD" />);
    const cash = tiles(host).find((t) => t.label === "Cash Balance");
    expect(cash).toEqual({ label: "Cash Balance", value: "100K", move: "19% YoY", good: false, bad: true });
    const revenue = tiles(host).find((t) => t.label === "Annual Revenue");
    expect(revenue?.move).toBe("No change YoY");
    expect(revenue?.good).toBe(false);

    const first = portfolio("p3", "Acme", "KWD", [financial(2026, FIN_2026, { quarter: 3 })], []);
    const one = mount(<PeriodReportDeck kind={FINANCIAL_KIND} portfolio={first} currency="KWD" />);
    expect(tiles(one)[0]).toMatchObject({ label: "Quarterly Revenue", move: "First quarter reported" });
  });
});

describe("PeriodReportDeck · Performance", () => {
  const p = portfolio(
    "p1",
    "Acme",
    "KWD",
    [financial(2026, FIN_2026), financial(2025, FIN_2025)],
    [performance(2026, PERF_2026), performance(2025, PERF_2025)],
  );

  it("headlines customers, and reads a cheaper CAC as good", () => {
    const host = mount(<PeriodReportDeck kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />);
    expect(text(host)).toContain("2026 at a glance · amounts in KWD · change against 2025");
    const byLabel = Object.fromEntries(tiles(host).map((t) => [t.label, t]));
    expect(byLabel["Total Customers"]).toMatchObject({ value: "1.5K", move: "50% YoY", good: true });
    expect(byLabel["Customer Retention"]).toMatchObject({ value: "80%", move: "No 2025 figure to compare", good: false, bad: false });
    expect(byLabel["Revenue per Customer"]).toMatchObject({ value: "240", move: "100% YoY", good: true });
    expect(byLabel["Acquisition Cost (CAC)"]).toMatchObject({ value: "40", move: "20% YoY", good: true, bad: false });
  });

  it("draws no chart either — the tiles and the table carry it", () => {
    const host = mount(<PeriodReportDeck kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />);
    expect(text(host)).not.toContain("Customers, year by year");
    expect(host.querySelector('[data-testid="series-area"]')).toBeNull();
    expect(row(host, "Total Customers")).toEqual(["Total Customers", "1,000", "1,500", "+50%"]);
  });

  it("names the latest period's markets under the table, and says nothing without them", () => {
    expect(text(mount(<PeriodReportDeck kind={PERFORMANCE_KIND} portfolio={p} currency="KWD" />))).not.toContain(
      "Active Markets in 2026",
    );

    const named = portfolio(
      "p5",
      "Acme",
      "KWD",
      [],
      [
        performance(2026, { ...PERF_2026, activeMarkets: 7 }, { markets: ["GCC", "EG"] }),
        performance(2025, PERF_2025, { markets: ["KW", "SA"] }),
      ],
    );
    const host = mount(<PeriodReportDeck kind={PERFORMANCE_KIND} portfolio={named} currency="KWD" />);
    const body = text(host);
    expect(body).toContain("Active Markets in 2026 · 7 countries");
    expect(body).toContain("GCC");
    expect(body).toContain("Egypt");
    expect(tiles(host).find((t) => t.label === "Active Markets")).toMatchObject({ value: "7", move: "250% YoY", good: true });
  });
});
