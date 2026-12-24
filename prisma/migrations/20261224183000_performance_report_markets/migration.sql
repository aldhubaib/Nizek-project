-- The markets a performance report covers, picked from a list rather than
-- typed as a number: ISO 3166-1 alpha-2 country codes and region codes such as
-- GCC (src/lib/markets.ts). The Active Markets figure is worked out from this
-- list when read. The typed count, "activeMarkets", stays for now: it is read
-- only where this list is empty, and dropped on the second push
-- (prisma/migrations-next/20261224183001_drop_active_markets_count).

ALTER TABLE "EquityPerformanceReport" ADD COLUMN "markets" TEXT[];
