import { describe, expect, it } from "vitest";
import {
  consumeHandoff,
  handoffKey,
  issueHandoff,
  safePanelPath,
  type HandoffStore,
} from "@/lib/panel-handoff";

function memoryStore(): HandoffStore & { size: () => number } {
  const rows = new Map<string, string>();
  return {
    size: () => rows.size,
    set: async (key, value) => {
      rows.set(key, value);
    },
    take: async (key) => {
      const value = rows.get(key) ?? null;
      rows.delete(key);
      return value;
    },
  };
}

describe("safePanelPath", () => {
  it("keeps a relative panel path, including a query", () => {
    expect(safePanelPath("/dashboard/projects/p?tab=notes&noteId=n")).toBe(
      "/dashboard/projects/p?tab=notes&noteId=n",
    );
  });

  it("rejects open redirects and dot segments", () => {
    expect(safePanelPath("https://evil.example/x")).toBeNull();
    expect(safePanelPath("//evil.example")).toBeNull();
    expect(safePanelPath("/\\evil.example")).toBeNull();
    expect(safePanelPath("/dashboard/../admin")).toBeNull();
    expect(safePanelPath("/%2e%2e/admin")).toBeNull();
    expect(safePanelPath("/%2f%2fevil.example")).toBeNull();
    expect(safePanelPath("/ok\nSet-Cookie: a=b")).toBeNull();
    expect(safePanelPath("")).toBeNull();
    expect(safePanelPath(null)).toBeNull();
  });
});

describe("handoff tokens", () => {
  it("stores a hash, returns the path once, and forgets the token", async () => {
    const store = memoryStore();
    const token = await issueHandoff(store, { userId: "user-1", path: "/dashboard" });
    expect(store.size()).toBe(1);
    expect([...token].join("")).not.toContain("user-1");
    const key = handoffKey(token);
    expect(key.startsWith("panel-handoff:")).toBe(true);
    expect(key).not.toContain(token);

    expect(await consumeHandoff(store, token)).toEqual({ userId: "user-1", path: "/dashboard" });
    expect(await consumeHandoff(store, token)).toBeNull();
    expect(store.size()).toBe(0);
  });

  it("drops a stored path that is no longer safe", async () => {
    const store = memoryStore();
    await store.set(
      handoffKey("raw-token"),
      JSON.stringify({ userId: "user-1", path: "https://evil.example" }),
      60,
    );
    expect(await consumeHandoff(store, "raw-token")).toBeNull();
  });
});
