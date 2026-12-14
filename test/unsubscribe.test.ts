import { queryObjects } from "node:v8";
import { expect, it } from "vitest";
import { createEmitter } from "../src/index.js";

it("retained unsubscribe functions release their subscribers after teardown", () => {
  class Subscriber {
    calls = 0;
    handle = () => {
      this.calls++;
    };
  }

  const bus = createEmitter<{ tick: number }>();
  const ctrl = new AbortController();
  const subscribe = () => bus.on("tick", new Subscriber().handle, { signal: ctrl.signal });
  const manual = subscribe();
  const aborted = subscribe();
  const once = bus.once("*", new Subscriber().handle);
  const disposed = bus.on("tick", new Subscriber().handle);
  expect(queryObjects(Subscriber)).toBe(4);

  manual();
  ctrl.abort();
  bus.emit("tick", 1);
  bus.dispose();
  expect(queryObjects(Subscriber)).toBe(0);

  // Keep the returned functions live across the heap check.
  for (const off of [manual, aborted, once, disposed]) off();
});
