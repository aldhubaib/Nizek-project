"use client";

// The markets a company sells in, picked from a list: every country, and the
// regions that stand for several, so "the GCC" is one pick rather than six.
//
// What's picked sits in the box as chips, with the number of countries it
// comes to — that number is the Active Markets figure. In the list, a country
// inside a picked region reads as ticked under that region's name; unticking
// it takes the region apart and leaves its other members, one by one.

import { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Globe, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  COMBOBOX_COLLISION_AVOIDANCE,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { countryFlag, sortedCountries } from "@/lib/countries";
import { MarketChip } from "@/components/equity/market-chips";
import {
  MARKET_REGIONS,
  marketCountries,
  normalizeMarkets,
  regionDescription,
  regionsCovering,
  toggleMarket,
} from "@/lib/markets";

const groupCls = "px-2 pb-1 pt-1.5 text-[11px] uppercase tracking-wide text-muted-foreground";
const rowCls = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-accent/60";

export function MarketPicker({
  id,
  value,
  onChange,
  disabled,
  placeholder = "Pick countries, or a region such as the GCC…",
}: {
  id?: string;
  /** Country and region codes. */
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  /** What the empty box says. */
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const countries = useMemo(() => sortedCountries(), []);
  const picked = useMemo(() => normalizeMarkets(value), [value]);
  const count = useMemo(() => marketCountries(picked).length, [picked]);

  const q = query.trim().toLowerCase();
  const regions = useMemo(
    () =>
      MARKET_REGIONS.filter(
        (region) =>
          !q ||
          region.name.toLowerCase().includes(q) ||
          region.code.toLowerCase().includes(q) ||
          region.longName?.toLowerCase().includes(q),
      ),
    [q],
  );
  const filtered = useMemo(
    () =>
      q
        ? countries.filter(
            (country) => country.name.toLowerCase().includes(q) || country.code.toLowerCase() === q,
          )
        : countries,
    [countries, q],
  );

  function pick(code: string) {
    onChange(toggleMarket(picked, code));
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        id={id}
        type="button"
        disabled={disabled}
        className="flex min-h-9 w-full items-center gap-2 rounded-lg border border-border bg-card px-2 py-1.5 text-start focus:outline-none focus:ring-1 focus:ring-primary/40 disabled:opacity-50"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {picked.length === 0 ? (
            <span className="text-s text-muted-foreground">{placeholder}</span>
          ) : (
            picked.map((code) => (
              <MarketChip key={code} code={code} onRemove={() => pick(code)} />
            ))
          )}
        </div>
        {count > 0 && (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {count} {count === 1 ? "country" : "countries"}
          </span>
        )}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionAvoidance={COMBOBOX_COLLISION_AVOIDANCE}
        className="flex w-80 max-h-[min(22rem,var(--available-height))] flex-col overflow-hidden p-2"
        initialFocus={() => {
          searchRef.current?.focus({ preventScroll: true });
          return false;
        }}
      >
        <div className="relative shrink-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              // A region that matches comes before a country that does: typing
              // "gcc" means the region, not a country with those letters.
              const first = regions[0]?.code ?? filtered[0]?.code;
              if (first) pick(first);
            }}
            placeholder="Search countries and regions"
            className="h-8 ps-8 text-s"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {regions.length === 0 && filtered.length === 0 ? (
            <p className="px-2 py-6 text-center text-s text-muted-foreground">
              No matches for “{query.trim()}”
            </p>
          ) : (
            <>
              {regions.length > 0 && (
                <>
                  <p className={groupCls}>Regions</p>
                  <ul>
                    {regions.map((region) => {
                      const on = picked.includes(region.code);
                      return (
                        <li key={region.code}>
                          <button
                            type="button"
                            onClick={() => pick(region.code)}
                            title={regionDescription(region)}
                            className={cn(rowCls, on && "bg-accent/40")}
                          >
                            <Globe
                              className="h-4 w-6 shrink-0 text-muted-foreground"
                              strokeWidth={1.5}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-s">{region.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {region.longName ? `${region.longName} · ` : ""}
                                {region.countries.length} countries
                              </span>
                            </span>
                            {on && <Check className="size-3.5 shrink-0 text-foreground" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {filtered.length > 0 && (
                <>
                  <p className={groupCls}>Countries</p>
                  <ul>
                    {filtered.map((country) => {
                      const explicit = picked.includes(country.code);
                      const via = explicit ? [] : regionsCovering(picked, country.code);
                      const on = explicit || via.length > 0;
                      return (
                        <li key={country.code}>
                          <button
                            type="button"
                            onClick={() => pick(country.code)}
                            className={cn(rowCls, on && "bg-accent/40")}
                          >
                            <span className="w-6 text-base leading-none">
                              {countryFlag(country.code)}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-s">{country.name}</span>
                            {via.length > 0 && (
                              <span className="shrink-0 text-xs text-muted-foreground">
                                in {via.map((region) => region.name).join(", ")}
                              </span>
                            )}
                            {on && <Check className="size-3.5 shrink-0 text-foreground" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
