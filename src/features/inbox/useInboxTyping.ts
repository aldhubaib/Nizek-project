import { useEffect, useMemo, useState } from "react";
import { firstName } from "@/lib/format";
import { useChannel, useRealtime, userChannel } from "@/realtime/centrifugo";

const TTL = 4000;

/** `conv:abc` → `conv-abc`, `project:x` → `project-x` (channel → inbox thread id). */
function threadIdFromChannel(channel: string): string | null {
  const idx = channel.indexOf(":");
  if (idx === -1) return null;
  const ns = channel.slice(0, idx);
  const rest = channel.slice(idx + 1);
  if (ns === "conv" || ns === "project") return `${ns}-${rest}`;
  return null;
}

type Typer = { name: string; at: number };

function labelFor(typers: Record<string, Typer>): string | null {
  const names = Object.values(typers)
    .sort((a, b) => b.at - a.at)
    .map((typer) => firstName(typer.name));
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return `${names[0]} and ${names.length - 1} others are typing…`;
}

/** "Name is typing…" per chat, from the personal channel. Empty when nobody is. */
export function useInboxTyping(): Record<string, string> {
  const rt = useRealtime();
  const [map, setMap] = useState<Record<string, Record<string, Typer>>>({});

  useChannel(rt ? userChannel(rt.memberId) : null, (data) => {
    const d = data as { type?: string; memberId?: string; name?: string; channel?: string } | null;
    if (!d || d.type !== "typing" || !d.channel || !d.memberId || !rt) return;
    if (d.memberId === rt.memberId) return;
    const id = threadIdFromChannel(d.channel);
    if (!id) return;
    const name = d.name?.trim() || "Someone";
    setMap((prev) => ({
      ...prev,
      [id]: { ...prev[id], [d.memberId!]: { name, at: Date.now() } },
    }));
  });

  useEffect(() => {
    const t = setInterval(() => {
      const cutoff = Date.now() - TTL;
      setMap((prev) => {
        let changed = false;
        const next: Record<string, Record<string, Typer>> = {};
        for (const [threadId, typers] of Object.entries(prev)) {
          const live: Record<string, Typer> = {};
          for (const [memberId, typer] of Object.entries(typers)) {
            if (typer.at >= cutoff) live[memberId] = typer;
            else changed = true;
          }
          if (Object.keys(live).length > 0) next[threadId] = live;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  return useMemo(() => {
    const labels: Record<string, string> = {};
    for (const [threadId, typers] of Object.entries(map)) {
      const label = labelFor(typers);
      if (label) labels[threadId] = label;
    }
    return labels;
  }, [map]);
}
