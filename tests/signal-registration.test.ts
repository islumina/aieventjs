import { getEventListeners } from "node:events";
import { expect, it, vi } from "vitest";
import { createEmitter } from "../src/index.js";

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
