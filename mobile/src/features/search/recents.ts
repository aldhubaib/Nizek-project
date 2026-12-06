import * as SecureStore from "expo-secure-store";

const KEY = "nizek.search.recents";
const MAX = 12;

export type SearchRecent = { kind: "person" | "chat"; id: string };

export async function loadRecents(): Promise<SearchRecent[]> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SearchRecent[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) => item && (item.kind === "person" || item.kind === "chat") && typeof item.id === "string",
    );
  } catch {
    return [];
  }
}

/** Most recent first. Opening the same person or chat moves them to the front. */
export function nextRecentList(prev: SearchRecent[], item: SearchRecent): SearchRecent[] {
  return [item, ...prev.filter((row) => !(row.kind === item.kind && row.id === item.id))].slice(0, MAX);
}

export async function rememberRecent(item: SearchRecent): Promise<SearchRecent[]> {
  const prev = await loadRecents();
  const next = nextRecentList(prev, item);
  await SecureStore.setItemAsync(KEY, JSON.stringify(next));
  return next;
}

export async function clearRecents(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
