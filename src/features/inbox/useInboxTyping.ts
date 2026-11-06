import { useEffect, useState } from "react";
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

/** Thread ids where someone else is typing right now (for the chat list). */
export function useInboxTyping(): Set<string> {
  const rt = useRealtime();
  const [map, setMap] = useState<Record<string, number>>({});

  useChannel(rt ? userChannel(rt.memberId) : null, (data) => {
    const d = data as { type?: string; memberId?: string; channel?: string } | null;
    if (!d || d.type !== "typing" || !d.channel || !rt) return;
    if (d.memberId === rt.memberId) return;
    const id = threadIdFromChannel(d.channel);
    if (!id) return;
    setMap((prev) => ({ ...prev, [id]: Date.now() }));
  });

  useEffect(() => {
    const t = setInterval(() => {
      const cutoff = Date.now() - TTL;
      setMap((prev) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v >= cutoff) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  return new Set(Object.keys(map));
}
