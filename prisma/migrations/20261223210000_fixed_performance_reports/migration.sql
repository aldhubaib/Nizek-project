-- Performance becomes one report per period, with fixed lines — the same shape
-- the financial statement took in 20261223200000_fixed_financial_statements.
--
-- Until now performance was read from the metric registry: whichever metrics
-- someone had defined, recorded as dated snapshots. From here every company is
-- read on the same eleven lines — total, active, paying and new customers,
-- customer growth, customer retention, transactions, acquisition spend, CAC,
-- ARPC and active markets — entered as seven figures for a year or a quarter,
-- with the other four worked out when read.
--
-- Nothing is dropped here. The registry and the dated readings (EquityMetric,
-- EquityPerformanceEntry, EquityPerformanceValue) stay until the release that
-- stopped reading them is the only one running; their drop is queued in
-- prisma/migrations-next. No reading had been recorded when this was written,
-- so there is nothing to carry across.

CREATE TABLE "EquityPerformanceReport" (
  "id"               TEXT NOT NULL,
  "portfolioId"      TEXT NOT NULL,
  "year"             INTEGER NOT NULL,
  -- 0 for the whole year, 1–4 for a quarter, as on EquityFinancialStatement.
  "quarter"          INTEGER NOT NULL DEFAULT 0,
  "totalCustomers"   INTEGER,
  "activeCustomers"  INTEGER,
  "payingCustomers"  INTEGER,
  "newCustomers"     INTEGER,
  "transactions"     INTEGER,
  "activeMarkets"    INTEGER,
  "acquisitionSpend" DOUBLE PRECISION,
  "notes"            TEXT,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EquityPerformanceReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EquityPerformanceReport_quarter_check" CHECK ("quarter" BETWEEN 0 AND 4)
);

CREATE UNIQUE INDEX "EquityPerformanceReport_portfolioId_year_quarter_key"
  ON "EquityPerformanceReport"("portfolioId", "year", "quarter");

CREATE INDEX "EquityPerformanceReport_portfolioId_year_idx"
  ON "EquityPerformanceReport"("portfolioId", "year");

ALTER TABLE "EquityPerformanceReport"
  ADD CONSTRAINT "EquityPerformanceReport_portfolioId_fkey"
  FOREIGN KEY ("portfolioId") REFERENCES "EquityPortfolio"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "EquityPerformanceReportDocument" (
  "id"        TEXT NOT NULL,
  "reportId"  TEXT NOT NULL,
  "filename"  TEXT NOT NULL,
  "url"       TEXT NOT NULL,
  "fileSize"  INTEGER,
  "mimeType"  TEXT,
  "order"     INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "EquityPerformanceReportDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EquityPerformanceReportDocument_reportId_idx"
  ON "EquityPerformanceReportDocument"("reportId");

ALTER TABLE "EquityPerformanceReportDocument"
  ADD CONSTRAINT "EquityPerformanceReportDocument_reportId_fkey"
  FOREIGN KEY ("reportId") REFERENCES "EquityPerformanceReport"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
