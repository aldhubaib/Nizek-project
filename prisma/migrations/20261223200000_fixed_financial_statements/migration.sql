-- Financial reports become one statement per period, with fixed lines.
--
-- Until now the financial figures were drawn from the metric registry, one
-- pack of monthly values per report. From here every company is read on the
-- same eleven lines — revenue, cost of revenue, gross profit, gross margin,
-- operating expenses, EBITDA, EBITDA margin, net profit, net margin, cash and
-- total assets — entered as six figures for a year or a quarter, with the other
-- five worked out when read.
--
-- Nothing is dropped here. The old pack tables (EquityFinancialReport,
-- EquityFinancialValue, EquityFinancialDocument) stay until the release that
-- stopped reading them is the only one running; their drop is queued in
-- prisma/migrations-next. No project had published a pack, so there is
-- nothing to carry across.

CREATE TABLE "EquityFinancialStatement" (
  "id"                TEXT NOT NULL,
  "portfolioId"       TEXT NOT NULL,
  "year"              INTEGER NOT NULL,
  -- 0 for the whole year, 1–4 for a quarter. A number rather than a nullable
  -- one so the unique key below holds: Postgres treats two NULLs as different.
  "quarter"           INTEGER NOT NULL DEFAULT 0,
  "audited"           BOOLEAN NOT NULL DEFAULT false,
  "revenue"           DOUBLE PRECISION,
  "costOfRevenue"     DOUBLE PRECISION,
  "operatingExpenses" DOUBLE PRECISION,
  "netProfit"         DOUBLE PRECISION,
  "cashBalance"       DOUBLE PRECISION,
  "totalAssets"       DOUBLE PRECISION,
  "notes"             TEXT,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EquityFinancialStatement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EquityFinancialStatement_quarter_check" CHECK ("quarter" BETWEEN 0 AND 4)
);

CREATE UNIQUE INDEX "EquityFinancialStatement_portfolioId_year_quarter_key"
  ON "EquityFinancialStatement"("portfolioId", "year", "quarter");

CREATE INDEX "EquityFinancialStatement_portfolioId_year_idx"
  ON "EquityFinancialStatement"("portfolioId", "year");

ALTER TABLE "EquityFinancialStatement"
  ADD CONSTRAINT "EquityFinancialStatement_portfolioId_fkey"
  FOREIGN KEY ("portfolioId") REFERENCES "EquityPortfolio"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "EquityFinancialStatementDocument" (
  "id"          TEXT NOT NULL,
  "statementId" TEXT NOT NULL,
  "filename"    TEXT NOT NULL,
  "url"         TEXT NOT NULL,
  "fileSize"    INTEGER,
  "mimeType"    TEXT,
  "order"       INTEGER NOT NULL DEFAULT 0,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "EquityFinancialStatementDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EquityFinancialStatementDocument_statementId_idx"
  ON "EquityFinancialStatementDocument"("statementId");

ALTER TABLE "EquityFinancialStatementDocument"
  ADD CONSTRAINT "EquityFinancialStatementDocument_statementId_fkey"
  FOREIGN KEY ("statementId") REFERENCES "EquityFinancialStatement"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
