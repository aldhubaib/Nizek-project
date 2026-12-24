-- SECOND PUSH ONLY. Move this folder into prisma/migrations once the release
-- that reads Active Markets off the "markets" list
-- (20261224183000_performance_report_markets) is the only one running on
-- Railway, and take the "activeMarkets" field out of prisma/schema.prisma and
-- the fallback out of src/actions/equity.ts in the same push.
--
-- Drops the Active Markets count as it was typed before the markets were picked
-- from a list. A report saved since then has the count worked out from its
-- list, so nothing is lost for those. Check first that no report still has a
-- count and an empty list:
--
--   SELECT id, year, quarter, "activeMarkets" FROM "EquityPerformanceReport"
--   WHERE "activeMarkets" IS NOT NULL AND coalesce(cardinality(markets), 0) = 0;
--
-- Any row that comes back should have its markets picked on the form before
-- this runs; its count goes with the column otherwise.

ALTER TABLE "EquityPerformanceReport" DROP COLUMN IF EXISTS "activeMarkets";
