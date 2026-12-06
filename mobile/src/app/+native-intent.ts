/**
 * Intercepts OS share handoffs routed via `expo-sharing` (`nizek://expo-sharing`
 * / `nizek-staging://expo-sharing`) and opens the chat picker at `/share`.
 * All other deep links (Better Auth callbacks, notifications) pass through unchanged.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const parsed = new URL(path);
    if (parsed.hostname === "expo-sharing") {
      return "/share";
    }
    return path;
  } catch {
    return path;
  }
}
