import assert from "node:assert/strict";
import { describe, it } from "node:test";

/**
 * Pure single-flight helper mirrored by auth-client.signOut. Kept here so the
 * concurrency contract is tested without loading Expo SecureStore.
 */
function createSingleFlight() {
  let inFlight: Promise<void> | null = null;
  let runs = 0;
  async function run(work: () => Promise<void>): Promise<void> {
    if (inFlight) return inFlight;
    runs += 1;
    inFlight = work().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }
  return {
    run,
    get runs() {
      return runs;
    },
    get busy() {
      return inFlight !== null;
    },
  };
}

describe("single-flight sign-out", () => {
  it("coalesces concurrent callers into one run", async () => {
    const flight = createSingleFlight();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const a = flight.run(() => gate);
    const b = flight.run(() => gate);
    assert.equal(flight.runs, 1);
    assert.equal(flight.busy, true);
    release();
    await Promise.all([a, b]);
    assert.equal(flight.busy, false);
    await flight.run(async () => {});
    assert.equal(flight.runs, 2);
  });
});
