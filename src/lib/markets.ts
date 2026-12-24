// The markets a company sells in: any country, and a few regions that stand
// for a set of countries so "the GCC" is one pick rather than six.
//
// A list of markets is stored as codes — ISO 3166-1 alpha-2 for a country, an
// upper-case word for a region — and read as the countries it covers: a region
// counts as each of its members, and a country inside a picked region is
// counted once. That number is the Active Markets figure on the performance
// report, so a company across the GCC and Egypt is in seven markets.

import { countryLabel, countryName, isCountryCode } from "@/lib/countries";

export interface MarketRegion {
  code: string;
  name: string;
  /** What the name is short for, where it is an abbreviation. */
  longName?: string;
  /** Members, as country codes. */
  countries: readonly string[];
}

const GCC = ["AE", "BH", "KW", "OM", "QA", "SA"] as const;
const LEVANT = ["IQ", "JO", "LB", "PS", "SY"] as const;
const NORTH_AFRICA = ["DZ", "EG", "LY", "MA", "SD", "TN"] as const;

/**
 * The regions offered, in the order the picker lists them. Membership is the
 * usual one in Gulf market reporting; where a company means something else by
 * a region, its countries can be picked one by one.
 */
export const MARKET_REGIONS: readonly MarketRegion[] = [
  { code: "GCC", name: "GCC", longName: "Gulf Cooperation Council", countries: GCC },
  { code: "LEVANT", name: "Levant", countries: LEVANT },
  { code: "NORTH_AFRICA", name: "North Africa", countries: NORTH_AFRICA },
  {
    code: "MENA",
    name: "MENA",
    longName: "Middle East and North Africa",
    countries: [...GCC, ...LEVANT, ...NORTH_AFRICA, "YE"],
  },
  {
    code: "EU",
    name: "European Union",
    countries: [
      "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
      "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
    ],
  },
  { code: "NORTH_AMERICA", name: "North America", countries: ["CA", "MX", "US"] },
  {
    code: "SOUTH_ASIA",
    name: "South Asia",
    countries: ["AF", "BD", "BT", "IN", "MV", "NP", "PK", "LK"],
  },
  {
    code: "ASEAN",
    name: "Southeast Asia",
    longName: "ASEAN",
    countries: ["BN", "KH", "ID", "LA", "MY", "MM", "PH", "SG", "TH", "VN"],
  },
];

const REGION = new Map(MARKET_REGIONS.map((region) => [region.code, region]));

export function regionOf(code: string): MarketRegion | undefined {
  return REGION.get(code.toUpperCase());
}

export function isRegionCode(code: string): boolean {
  return REGION.has(code.toUpperCase());
}

/** A country or a region — anything the picker can hand back. */
export function isMarketCode(code: string): boolean {
  return isCountryCode(code) || isRegionCode(code);
}

/** The countries a list of markets covers, each once. */
export function marketCountries(markets: readonly string[]): string[] {
  const covered = new Set<string>();
  for (const code of markets) {
    const region = regionOf(code);
    if (region) for (const country of region.countries) covered.add(country);
    else if (isCountryCode(code)) covered.add(code.toUpperCase());
  }
  return [...covered];
}

/** How many markets a list comes to — the Active Markets figure. */
export function countMarkets(markets: readonly string[]): number {
  return marketCountries(markets).length;
}

/** The regions on the list that have this country as a member. */
export function regionsCovering(markets: readonly string[], country: string): MarketRegion[] {
  const upper = country.toUpperCase();
  return markets
    .map(regionOf)
    .filter((region): region is MarketRegion => region != null && region.countries.includes(upper));
}

/**
 * The list tidied, which is how it is stored: upper-case, known codes only, no
 * repeats, nothing a picked region already covers — a country inside it, or a
 * smaller region inside it — and in a fixed order, regions first as offered and
 * then countries by name, so the same markets always read the same way.
 */
export function normalizeMarkets(raw: readonly string[]): string[] {
  const codes = [...new Set(raw.map((code) => code.trim().toUpperCase()))].filter(isMarketCode);
  const regions = codes.filter(isRegionCode);
  const coveredBy = (country: string, except?: string) =>
    regions.some((code) => code !== except && regionOf(code)!.countries.includes(country));

  const keptRegions = MARKET_REGIONS.map((region) => region.code).filter(
    (code) =>
      regions.includes(code) &&
      !regionOf(code)!.countries.every((country) => coveredBy(country, code)),
  );
  const keptCountries = codes
    .filter((code) => isCountryCode(code) && !coveredBy(code))
    .sort((a, b) => countryName(a).localeCompare(countryName(b)));
  return [...keptRegions, ...keptCountries];
}

/**
 * A market clicked in the picker. A pick on the list comes off it. A region
 * picked swallows the countries and smaller regions it covers. A country inside
 * a picked region, unticked, takes the region apart: the region goes and its
 * other members stay, one by one — "the GCC except Qatar" in one click.
 */
export function toggleMarket(markets: readonly string[], code: string): string[] {
  const list = normalizeMarkets(markets);
  const upper = code.trim().toUpperCase();
  if (!isMarketCode(upper)) return list;
  if (list.includes(upper)) return list.filter((item) => item !== upper);
  if (isRegionCode(upper)) return normalizeMarkets([...list, upper]);

  const covering = regionsCovering(list, upper);
  if (covering.length === 0) return normalizeMarkets([...list, upper]);
  const expanded = list.flatMap((item) =>
    covering.some((region) => region.code === item) ? [...regionOf(item)!.countries] : [item],
  );
  return normalizeMarkets(expanded.filter((item) => item !== upper));
}

/** "Kuwait", "GCC" — a market by name, the code itself where it isn't known. */
export function marketName(code: string): string {
  const region = regionOf(code);
  if (region) return region.name;
  return isCountryCode(code) ? countryName(code) : code.toUpperCase();
}

/** "🇰🇼 Kuwait", "GCC" — as a chip reads it. A region has no flag. */
export function marketLabel(code: string): string {
  return regionOf(code) ? marketName(code) : isCountryCode(code) ? countryLabel(code) : code;
}

/** "Gulf Cooperation Council · 6 countries: Bahrain, Kuwait, …" — a region spelled out. */
export function regionDescription(region: MarketRegion): string {
  const members = region.countries.map(countryName).sort((a, b) => a.localeCompare(b));
  const count = `${region.countries.length} countries`;
  return `${region.longName ? `${region.longName} · ` : ""}${count}: ${members.join(", ")}`;
}

/** "GCC, Egypt" — the list in words, for the history and plain text. */
export function marketsText(markets: readonly string[]): string {
  return normalizeMarkets(markets).map(marketName).join(", ");
}
