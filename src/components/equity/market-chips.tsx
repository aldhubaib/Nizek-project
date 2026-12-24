"use client";

// Markets as chips: a flag and a name for a country; a name and how many
// countries it stands for, for a region, with the countries spelled out on
// hover. Read-only unless handed something to do on remove.

import { Globe, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { countryFlag, countryName } from "@/lib/countries";
import { normalizeMarkets, regionDescription, regionOf } from "@/lib/markets";

export function MarketChip({
  code,
  onRemove,
  className,
}: {
  code: string;
  onRemove?: () => void;
  className?: string;
}) {
  const region = regionOf(code);
  const name = region ? region.name : countryName(code);
  return (
    <span
      title={region ? regionDescription(region) : undefined}
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs text-foreground",
        className,
      )}
    >
      {region ? (
        <Globe className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.5} />
      ) : (
        <span className="text-sm leading-none">{countryFlag(code)}</span>
      )}
      {name}
      {region && <span className="text-muted-foreground">· {region.countries.length}</span>}
      {onRemove && (
        // A span, not a button: the chips sit inside the picker's button, and
        // a button can't hold another.
        <span
          role="button"
          tabIndex={0}
          aria-label={`Remove ${name}`}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          className="text-muted-foreground hover:text-destructive"
        >
          <X className="size-2.5" />
        </span>
      )}
    </span>
  );
}

/** A market list as chips, tidied the way it is stored. Nothing for an empty list. */
export function MarketChips({
  markets,
  className,
}: {
  markets: readonly string[];
  className?: string;
}) {
  const codes = normalizeMarkets(markets);
  if (codes.length === 0) return null;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {codes.map((code) => (
        <MarketChip key={code} code={code} />
      ))}
    </span>
  );
}
