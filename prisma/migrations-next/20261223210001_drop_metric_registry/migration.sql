-- SECOND PUSH ONLY. Move this folder into prisma/migrations once the release
-- that stopped reading these tables (20261223200000_fixed_financial_statements
-- and 20261223210000_fixed_performance_reports) is the only one running on
-- Railway. Deploying it together with that release would break the previous
-- replica while the two overlap.
--
-- Drops the metric registry and everything that was drawn from it: the monthly
-- financial packs, replaced by EquityFinancialStatement, and the dated
-- performance readings, replaced by EquityPerformanceReport. Both new tables
-- have fixed lines, so nothing offers a registry metric any more.
--
-- Nothing is carried across. No project had published a pack and no reading
-- had been recorded when the fixed reports replaced them; the registry held
-- one row ("Revenue"). Check that this still holds before moving the folder —
-- anything recorded against the old tables in the meantime goes with them.

DROP TABLE IF EXISTS "EquityFinancialValue";
DROP TABLE IF EXISTS "EquityFinancialDocument";
DROP TABLE IF EXISTS "EquityFinancialReport";

DROP TABLE IF EXISTS "EquityPerformanceValue";
DROP TABLE IF EXISTS "EquityPerformanceEntry";
DROP TABLE IF EXISTS "EquityMetric";
