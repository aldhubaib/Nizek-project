// Markets: the countries a list covers, how a region counts, and what one
// click in the picker does to the list.

import { describe, expect, it } from "vitest";
import { isCountryCode } from "@/lib/countries";
import {
  MARKET_REGIONS,
  countMarkets,
  isMarketCode,
  marketCountries,
  marketLabel,
  marketName,
  marketsText,
  normalizeMarkets,
  regionDescription,
  toggleMarket,
} from "@/lib/markets";

describe("the regions", () => {
  it("are made of known countries, each once, under codes no country uses", () => {
    for (const region of MARKET_REGIONS) {
      expect(region.countries.every(isCountryCode), region.code).toBe(true);
      expect(new Set(region.countries).size, region.code).toBe(region.countries.length);
      expect(isCountryCode(region.code), region.code).toBe(false);
    }
  });

  it("put the GCC at six and MENA at eighteen", () => {
    expect(countMarkets(["GCC"])).toBe(6);
    expect(countMarkets(["MENA"])).toBe(18);
    expect(regionDescription(MARKET_REGIONS[0])).toBe(
      "Gulf Cooperation Council · 6 countries: Bahrain, Kuwait, Oman, Qatar, Saudi Arabia, United Arab Emirates",
    );
  });
});

describe("counting", () => {
  it("counts a region as its countries and a country inside it once", () => {
    expect(countMarkets(["GCC", "EG"])).toBe(7);
    expect(countMarkets(["GCC", "KW"])).toBe(6);
    expect(countMarkets(["GCC", "MENA"])).toBe(18);
    expect(marketCountries(["KW", "kw", "EG"])).toEqual(["KW", "EG"]);
    expect(countMarkets([])).toBe(0);
  });

  it("knows a country, a region, and nothing else", () => {
    expect(isMarketCode("kw")).toBe(true);
    expect(isMarketCode("gcc")).toBe(true);
    expect(isMarketCode("XX")).toBe(false);
    expect(isMarketCode("Kuwait")).toBe(false);
  });
});

describe("normalizeMarkets", () => {
  it("drops what a picked region already covers, and orders regions first then countries by name", () => {
    expect(normalizeMarkets(["eg", "KW", "GCC", "US", "EG", "kw"])).toEqual(["GCC", "EG", "US"]);
    expect(normalizeMarkets(["GCC", "MENA", "LEVANT"])).toEqual(["MENA"]);
    expect(normalizeMarkets(["ZA", "AE", "AF"])).toEqual(["AF", "ZA", "AE"]);
  });

  it("leaves unknown codes out", () => {
    expect(normalizeMarkets(["XX", "", "KW"])).toEqual(["KW"]);
  });
});

describe("toggleMarket", () => {
  it("adds a country, and takes it off again", () => {
    expect(toggleMarket([], "KW")).toEqual(["KW"]);
    expect(toggleMarket(["KW"], "KW")).toEqual([]);
  });

  it("adding a region swallows the countries it covers", () => {
    expect(toggleMarket(["KW", "EG"], "GCC")).toEqual(["GCC", "EG"]);
    expect(toggleMarket(["GCC", "EG"], "GCC")).toEqual(["EG"]);
  });

  it("unticking a country inside a region leaves the rest of the region one by one", () => {
    expect(toggleMarket(["GCC"], "QA")).toEqual(["BH", "KW", "OM", "SA", "AE"]);
    expect(countMarkets(toggleMarket(["GCC", "EG"], "QA"))).toBe(6);
  });

  it("ignores a code it doesn't know", () => {
    expect(toggleMarket(["GCC"], "Qatar")).toEqual(["GCC"]);
  });
});

describe("names", () => {
  it("reads a country by name with its flag, and a region by name alone", () => {
    expect(marketName("KW")).toBe("Kuwait");
    expect(marketName("GCC")).toBe("GCC");
    expect(marketLabel("KW")).toBe("🇰🇼 Kuwait");
    expect(marketLabel("GCC")).toBe("GCC");
    expect(marketsText(["EG", "GCC"])).toBe("GCC, Egypt");
  });
});
