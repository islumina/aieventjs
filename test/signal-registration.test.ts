import { getEventListeners } from "node:events";
import { expect, it, vi } from "vitest";
import { createEmitter } from "../src/index.js";

it("retries signal cleanup when unsubscribe is called again after a detach error", () => {
  const bus = createEmitter<{ tick: number }>();
  const { signal } = new AbortController();
  const off = bus.on("tick", () => {}, { signal });
  const error = new Error("try again");
  vi.spyOn(signal, "removeEventListener").mockImplementationOnce(() => {
    throw error;
  });

  expect(off).toThrow(error);
  off();
  expect(getEventListeners(signal, "abort")).toHaveLength(0);
  expect(bus).toHaveProperty("_mapSize", 0);
});

it("rolls back the abort listener if signal registration throws after attaching it", () => {
  const bus = createEmitter<{ tick: number }>();
  const { signal } = new AbortController();
  const attach = signal.addEventListener.bind(signal);
  const failure = new Error("failed after attaching");
  vi.spyOn(signal, "addEventListener").mockImplementation((...args) => {
    attach(...args);
    throw failure;
  });
  const handler = vi.fn();

  expect(() => bus.on("tick", handler, { signal })).toThrow(failure);
  bus.emit("tick", 1);
  expect(handler).not.toHaveBeenCalled();
  expect(getEventListeners(signal, "abort")).toHaveLength(0);
});

it("propagates the original registration error if rollback also throws", () => {
  const { signal } = new AbortController();
  const error = new RangeError("registration failed");
  vi.spyOn(signal, "addEventListener").mockImplementation(() => {
    throw error;
  });
  vi.spyOn(signal, "removeEventListener").mockImplementation(() => {
    throw new Error("cleanup failed");
  });
  expect(() => createEmitter().on("*", () => {}, { signal })).toThrow(error);
});

it.each(["abort", "dispose"] as const)(
  "releases a pending subscription when %s runs during signal attachment",
  (action) => {
    const bus = createEmitter<{ tick: number }>();
    const ctrl = new AbortController();
    const { signal } = ctrl;
    const attach = signal.addEventListener.bind(signal);
    vi.spyOn(signal, "addEventListener").mockImplementation((...args) => {
      attach(...args);
      if (action === "abort") ctrl.abort();
      else bus.dispose();
    });
    const off = bus.on("tick", () => {}, { signal });
    expect(bus).toHaveProperty("_mapSize", 0);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
    off();
  },
);
