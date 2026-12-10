import { describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  createEmitter,
  type Emitter,
  EmitterDisposedError,
  EmitterError,
  type EventHandler,
  type WildcardHandler,
} from "../src/index.js";

// ---------------------------------------------------------------------------
// Shared event-map fixture
// ---------------------------------------------------------------------------

type Events = {
  ping: { n: number };
  pong: string;
  count: number;
};

// ---------------------------------------------------------------------------
// A. Typed dispatch & basic flow
// ---------------------------------------------------------------------------

describe("A. Typed dispatch & basic flow", () => {
  it("A1. createEmitter returns an emitter object", () => {
    const bus = createEmitter<Events>();
    expect(bus).toBeDefined();
    expect(typeof bus.on).toBe("function");
    expect(typeof bus.emit).toBe("function");
    expect(typeof bus.off).toBe("function");
    expect(typeof bus.once).toBe("function");
    expect(typeof bus.clear).toBe("function");
    expect(typeof bus.dispose).toBe("function");
  });

  it("A2. on + emit fires the handler with the payload", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("ping", fn);
    bus.emit("ping", { n: 42 });
    expect(fn).toHaveBeenCalledOnce();
    expect(fn).toHaveBeenCalledWith({ n: 42 });
  });

  it("A3. on twice + emit fires both in registration order", () => {
    const bus = createEmitter<Events>();
    const order: number[] = [];
    bus.on("ping", () => order.push(1));
    bus.on("ping", () => order.push(2));
    bus.emit("ping", { n: 0 });
    expect(order).toEqual([1, 2]);
  });

  it("A4. emit on a type with no handlers is a no-op", () => {
    const bus = createEmitter<Events>();
    expect(() => bus.emit("ping", { n: 0 })).not.toThrow();
  });

  it("A5. methods are destructurable", () => {
    const bus = createEmitter<Events>();
    const { on, emit, once, off, clear, dispose } = bus;
    const fn = vi.fn();
    on("ping", fn);
    emit("ping", { n: 1 });
    expect(fn).toHaveBeenCalledOnce();
    // confirm the rest are callable without `this`
    expect(() => once("ping", () => {})).not.toThrow();
    expect(() => off("ping")).not.toThrow();
    expect(() => clear()).not.toThrow();
    expect(() => dispose()).not.toThrow();
  });

  it("A6. typed events: TS payload type matches at compile (smoke)", () => {
    const bus = createEmitter<Events>();
    // compile-time check: handler receives the correct payload type
    bus.on("ping", (p) => {
      const _n: number = p.n;
      void _n;
    });
    bus.emit("ping", { n: 7 });
  });
});

// ---------------------------------------------------------------------------
// B. Unsubscribe function
// ---------------------------------------------------------------------------

describe("B. Unsubscribe function", () => {
  it("B1. on() returns a function; calling it removes the handler", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    const unsub = bus.on("ping", fn);
    expect(typeof unsub).toBe("function");
    unsub();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("B2. unsubscribe is idempotent", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    const unsub = bus.on("ping", fn);
    unsub();
    expect(() => unsub()).not.toThrow();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("B3. unsubscribe before any emit cleanly removes", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    const unsub = bus.on("ping", fn);
    unsub();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("B4. unsubscribe one handler does NOT affect siblings", () => {
    const bus = createEmitter<Events>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    const unsub1 = bus.on("ping", fn1);
    bus.on("ping", fn2);
    unsub1();
    bus.emit("ping", { n: 1 });
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).toHaveBeenCalledOnce();
  });

  it("B5. unsubscribe after clear() is a no-op (no crash)", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    const unsub = bus.on("ping", fn);
    bus.clear();
    expect(() => unsub()).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// C. once
// ---------------------------------------------------------------------------

describe("C. once", () => {
  it("C1. once + emit fires exactly once", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.once("ping", fn);
    bus.emit("ping", { n: 1 });
    expect(fn).toHaveBeenCalledOnce();
  });

  it("C2. once + emit twice fires only first", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.once("ping", fn);
    bus.emit("ping", { n: 1 });
    bus.emit("ping", { n: 2 });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("C3. once removes itself BEFORE invoking user handler", () => {
    const bus = createEmitter<Events>();
    let callCount = 0;
    bus.once("ping", () => {
      callCount++;
      // re-register inside once handler — should fire on NEXT emit, not loop
      bus.once("ping", () => {
        callCount++;
      });
    });
    bus.emit("ping", { n: 1 });
    expect(callCount).toBe(1);
    bus.emit("ping", { n: 2 });
    expect(callCount).toBe(2);
  });

  it("C4. once handler with signal + abort before emit — never fires", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const fn = vi.fn();
    bus.on("ping", fn, { once: true, signal: ctrl.signal });
    ctrl.abort();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("C5. once + wildcard fires exactly once on next emit of any type", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("*", fn, { once: true });
    bus.emit("ping", { n: 1 });
    bus.emit("pong", "hi");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// D. off
// ---------------------------------------------------------------------------

describe("D. off", () => {
  it("D1. off(type, handler) removes by identity", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("ping", fn);
    bus.off("ping", fn);
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("D2. off(type) without handler clears all of that type", () => {
    const bus = createEmitter<Events>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    bus.on("ping", fn1);
    bus.on("ping", fn2);
    bus.off("ping");
    bus.emit("ping", { n: 1 });
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).not.toHaveBeenCalled();
  });

  it("D3. off(type, h) on never-registered h is silent no-op", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    expect(() => bus.off("ping", fn)).not.toThrow();
  });

  it("D4. off('*') clears all wildcards", () => {
    const bus = createEmitter<Events>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    bus.on("*", fn1);
    bus.on("*", fn2);
    bus.off("*");
    bus.emit("ping", { n: 1 });
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).not.toHaveBeenCalled();
  });

  it("D5. off(type, userHandler) matches once-wrapped entry by user identity", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.once("ping", fn);
    bus.off("ping", fn); // match by user handler, not wrapper
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// E. AbortSignal
// ---------------------------------------------------------------------------

describe("E. AbortSignal", () => {
  it("E1. on with pre-aborted signal — no register, no fire", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    ctrl.abort();
    const fn = vi.fn();
    bus.on("ping", fn, { signal: ctrl.signal });
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("E2. on with signal — abort mid-life removes handler", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const fn = vi.fn();
    bus.on("ping", fn, { signal: ctrl.signal });
    ctrl.abort();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("E3. abort detaches the listener (removeEventListener called)", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    const fn = vi.fn();
    const unsub = bus.on("ping", fn, { signal: ctrl.signal });
    unsub();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("E4. manual unsubscribe before abort — abort listener detached cleanly", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const fn = vi.fn();
    const unsub = bus.on("ping", fn, { signal: ctrl.signal });
    unsub(); // remove manually first
    expect(() => ctrl.abort()).not.toThrow(); // abort should not crash
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("E5. abort during dispatch — snapshot already in flight, current emit completes", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const results: string[] = [];
    bus.on("ping", () => {
      results.push("before-abort");
      ctrl.abort(); // abort during dispatch
      results.push("after-abort");
    });
    bus.on("ping", () => {
      results.push("sibling");
    });
    bus.emit("ping", { n: 1 });
    // Both handlers were in the snapshot before abort fired — both complete.
    expect(results).toEqual(["before-abort", "after-abort", "sibling"]);
  });

  it("E6. signal: undefined explicit (plain-JS / non-exactOptionalPropertyTypes caller) — same as no signal", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("ping", fn, { signal: undefined as unknown as AbortSignal });
    bus.emit("ping", { n: 1 });
    expect(fn).toHaveBeenCalledOnce();
  });

  it("E7. signal: null (plain-JS / `as any` caller) — treated like undefined, does not throw, handler still fires and unsubscribes normally", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    let unsub: (() => void) | undefined;
    expect(() => {
      unsub = bus.on("ping", fn, { signal: null as unknown as AbortSignal });
    }).not.toThrow();
    bus.emit("ping", { n: 1 });
    expect(fn).toHaveBeenCalledOnce();
    unsub?.();
    bus.emit("ping", { n: 2 });
    expect(fn).toHaveBeenCalledOnce();
  });

  it("E8. signal: null with once:true (typed) — registers cleanly, fires exactly once, repeated emits never throw", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    expect(() => {
      bus.on("ping", fn, { signal: null as unknown as AbortSignal, once: true });
    }).not.toThrow();
    bus.emit("ping", { n: 1 });
    expect(fn).toHaveBeenCalledOnce();
    expect(() => bus.emit("ping", { n: 2 })).not.toThrow();
    expect(fn).toHaveBeenCalledOnce();
  });

  it("E9. signal: null with once:true (wildcard) — registers cleanly, fires exactly once, repeated emits never throw", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    expect(() => {
      bus.on("*", fn, { signal: null as unknown as AbortSignal, once: true });
    }).not.toThrow();
    bus.emit("ping", { n: 1 });
    expect(fn).toHaveBeenCalledOnce();
    expect(() => bus.emit("ping", { n: 2 })).not.toThrow();
    expect(fn).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// F. Wildcard
// ---------------------------------------------------------------------------

describe("F. Wildcard", () => {
  it("F1. on('*', h) fires for every type", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("*", fn);
    bus.emit("ping", { n: 1 });
    bus.emit("pong", "hello");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("F2. wildcard receives (type, payload)", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("*", fn);
    bus.emit("ping", { n: 5 });
    expect(fn).toHaveBeenCalledWith("ping", { n: 5 });
  });

  it("F3. wildcards fire AFTER typed handlers", () => {
    const bus = createEmitter<Events>();
    const order: string[] = [];
    bus.on("ping", () => order.push("typed"));
    bus.on("*", () => order.push("wild"));
    bus.emit("ping", { n: 1 });
    expect(order).toEqual(["typed", "wild"]);
  });

  it("F4. off('*', h) removes one wildcard", () => {
    const bus = createEmitter<Events>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    bus.on("*", fn1);
    bus.on("*", fn2);
    bus.off("*", fn1);
    bus.emit("ping", { n: 1 });
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).toHaveBeenCalledOnce();
  });

  it("F5. once + wildcard fires exactly once", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.once("ping", fn as EventHandler<{ n: number }>);
    bus.emit("ping", { n: 1 });
    bus.emit("ping", { n: 2 });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// G. Re-entrancy
// ---------------------------------------------------------------------------

describe("G. Re-entrancy", () => {
  it("G1. emit inside handler (same type) — re-entrant emit runs to completion", () => {
    const bus = createEmitter<Events>();
    const results: number[] = [];
    let depth = 0;
    bus.on("count", (n) => {
      results.push(n);
      if (depth === 0) {
        depth++;
        bus.emit("count", 99); // re-entrant
      }
    });
    bus.emit("count", 1);
    expect(results).toEqual([1, 99]);
  });

  it("G2. emit inside handler (different type) — runs to completion", () => {
    const bus = createEmitter<Events>();
    const results: string[] = [];
    bus.on("ping", () => {
      results.push("ping");
      bus.emit("pong", "inner");
    });
    bus.on("pong", (s) => {
      results.push(`pong:${s}`);
    });
    bus.emit("ping", { n: 1 });
    expect(results).toEqual(["ping", "pong:inner"]);
  });

  it("G3. on inside handler — new handler NOT fired this emit", () => {
    const bus = createEmitter<Events>();
    const lateHandler = vi.fn();
    bus.on("ping", () => {
      bus.on("ping", lateHandler);
    });
    bus.emit("ping", { n: 1 });
    expect(lateHandler).not.toHaveBeenCalled();
    // fires next emit
    bus.emit("ping", { n: 2 });
    expect(lateHandler).toHaveBeenCalledOnce();
  });

  it("G4. off inside handler (self) — current handler still completes; snapshot siblings fire", () => {
    const bus = createEmitter<Events>();
    const log: string[] = [];
    const ref: { unsub: (() => void) | undefined } = { unsub: undefined };
    ref.unsub = bus.on("ping", () => {
      ref.unsub?.();
      log.push("self");
    });
    bus.on("ping", () => log.push("sibling"));
    bus.emit("ping", { n: 1 });
    expect(log).toEqual(["self", "sibling"]);
  });

  // ai*js fan-out rule (0.6.0): the outer dispatch keeps iterating its
  // pre-taken snapshot but skips every entry removed meanwhile, whatever the
  // removal path. (Before 0.6.0 a removed sibling still received the
  // in-flight event, mitt-style.)
  it("G5. off inside handler (sibling) — removed sibling is skipped for the rest of the dispatch", () => {
    const bus = createEmitter<Events>();
    const log: string[] = [];
    const sibling = vi.fn(() => log.push("sibling"));
    bus.on("ping", () => {
      bus.off("ping", sibling);
      log.push("first");
    });
    bus.on("ping", sibling);
    bus.emit("ping", { n: 1 });
    expect(log).toEqual(["first"]);
    bus.emit("ping", { n: 2 });
    expect(sibling).not.toHaveBeenCalled();
  });

  it("G6. dispose inside handler — the rest of the snapshot is skipped; re-entrant emit throws", () => {
    const bus = createEmitter<Events>();
    const log: string[] = [];
    bus.on("ping", () => {
      bus.dispose();
      log.push("after-dispose");
      // re-entrant emit must throw
      expect(() => bus.emit("ping", { n: 2 })).toThrow(EmitterDisposedError);
    });
    bus.on("ping", () => log.push("sibling"));
    bus.emit("ping", { n: 1 });
    expect(log).toEqual(["after-dispose"]);
  });

  it("G6a. dispose inside a typed handler — a wildcard handler already in the snapshot is skipped", () => {
    const bus = createEmitter<Events>();
    const wild = vi.fn();
    bus.on("ping", () => {
      bus.dispose();
    });
    bus.on("*", wild);
    expect(() => bus.emit("ping", { n: 1 })).not.toThrow();
    expect(wild).not.toHaveBeenCalled();
  });

  type Removal = (bus: Emitter<Events>, unsub: () => void, ctrl: AbortController) => void;
  it.each<{ name: string; wild: boolean; remove: Removal }>([
    { name: "its unsubscribe function", wild: false, remove: (_b, unsub) => unsub() },
    { name: "off(type)", wild: false, remove: (bus) => bus.off("ping") },
    { name: "off('*')", wild: true, remove: (bus) => bus.off("*") },
    { name: "clear()", wild: true, remove: (bus) => bus.clear() },
    { name: "its aborted signal", wild: false, remove: (_b, _u, ctrl) => ctrl.abort() },
  ])("G6b. a not-yet-called snapshot entry removed via $name is skipped", ({ wild, remove }) => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const late = vi.fn();
    let unsub = () => {};
    bus.on("ping", () => remove(bus, unsub, ctrl));
    unsub = wild
      ? bus.on("*", late, { signal: ctrl.signal })
      : bus.on("ping", late, { signal: ctrl.signal });
    bus.emit("ping", { n: 1 });
    expect(late).not.toHaveBeenCalled();
  });

  it("G6c. a sibling removed and re-added mid-dispatch is skipped now and fires on the next emit", () => {
    const bus = createEmitter<Events>();
    const sibling = vi.fn();
    bus.on("ping", (p) => {
      if (p.n === 1) {
        bus.off("ping", sibling);
        bus.on("ping", sibling); // new entry: not in this dispatch's snapshot
      }
    });
    bus.on("ping", sibling);
    bus.emit("ping", { n: 1 });
    expect(sibling).not.toHaveBeenCalled();
    bus.emit("ping", { n: 2 });
    expect(sibling).toHaveBeenCalledOnce();
    expect(sibling).toHaveBeenCalledWith({ n: 2 });
  });

  it("G6d. a nested emit runs to completion before the outer dispatch resumes (depth-first)", () => {
    const bus = createEmitter<Events>();
    const log: string[] = [];
    bus.on("ping", () => {
      log.push("ping:1");
      bus.emit("pong", "inner");
      log.push("ping:1-after");
    });
    bus.on("ping", () => log.push("ping:2"));
    bus.on("pong", () => log.push("pong"));
    bus.on("*", (type) => log.push(`*:${String(type)}`));
    bus.emit("ping", { n: 1 });
    expect(log).toEqual(["ping:1", "pong", "*:pong", "ping:1-after", "ping:2", "*:ping"]);
  });

  it("G7. typed handler adding a wildcard mid-emit — new wildcard NOT fired this emit", () => {
    const bus = createEmitter<Events>();
    const order: string[] = [];
    bus.on("ping", () => {
      order.push("typed");
      bus.on("*", (type) => order.push(`wild:${String(type)}`));
    });
    bus.emit("ping", { n: 1 });
    // typed fires; wildcard registered DURING the typed dispatch must NOT
    // appear in this emit because both arrays snapshot before either loop.
    expect(order).toEqual(["typed"]);
    // next emit picks it up.
    bus.emit("ping", { n: 2 });
    expect(order).toEqual(["typed", "typed", "wild:ping"]);
  });

  it("G8. typed handler removing a wildcard mid-emit — the snapshot wildcard is skipped", () => {
    const bus = createEmitter<Events>();
    const order: string[] = [];
    const offWild = bus.on("*", (type) => order.push(`wild:${String(type)}`));
    bus.on("ping", () => {
      order.push("typed");
      offWild();
    });
    bus.emit("ping", { n: 1 });
    // wildcard was in the snapshot when emit began, but was removed before
    // the wildcard loop reached it: skipped (ai*js fan-out rule, 0.6.0).
    expect(order).toEqual(["typed"]);
    order.length = 0;
    bus.emit("ping", { n: 2 });
    expect(order).toEqual(["typed"]);
  });

  it("G9. wildcard once consumed by a nested emit does NOT fire again from the outer snapshot", () => {
    const bus = createEmitter<{ a: number; b: number }>();
    const calls: [string, number][] = [];
    bus.on("*", (t, p) => calls.push([t as string, p]), { once: true });
    bus.on("a", () => bus.emit("b", 2));
    bus.emit("a", 1);
    expect(calls).toEqual([["b", 2]]);
  });

  it("G10. typed once consumed by a nested same-type emit does NOT fire again (once() and on({ once }))", () => {
    for (const viaOn of [false, true]) {
      const bus = createEmitter<{ x: number }>();
      const h = vi.fn();
      let depth = 0;
      bus.on("x", () => {
        if (depth++ === 0) bus.emit("x", 2);
      });
      if (viaOn) bus.on("x", h, { once: true });
      else bus.once("x", h);
      bus.emit("x", 1);
      expect(h).toHaveBeenCalledOnce();
      expect(h).toHaveBeenCalledWith(2);
    }
  });
});

// ---------------------------------------------------------------------------
// H. dispose
// ---------------------------------------------------------------------------

describe("H. dispose", () => {
  it("H1. dispose is idempotent", () => {
    const bus = createEmitter<Events>();
    bus.dispose();
    expect(() => bus.dispose()).not.toThrow();
  });

  it("H2. on after dispose throws EmitterDisposedError", () => {
    const bus = createEmitter<Events>();
    bus.dispose();
    expect(() => bus.on("ping", () => {})).toThrow(EmitterDisposedError);
  });

  it("H3. emit after dispose throws", () => {
    const bus = createEmitter<Events>();
    bus.dispose();
    expect(() => bus.emit("ping", { n: 1 })).toThrow(EmitterDisposedError);
  });

  it("H4. disposed getter reflects state", () => {
    const bus = createEmitter<Events>();
    expect(bus.disposed).toBe(false);
    bus.dispose();
    expect(bus.disposed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// I. clear
// ---------------------------------------------------------------------------

describe("I. clear", () => {
  it("I1. clear empties handlers; emitter still usable", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    bus.on("ping", fn);
    bus.clear();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
    // still usable
    const fn2 = vi.fn();
    bus.on("ping", fn2);
    bus.emit("ping", { n: 2 });
    expect(fn2).toHaveBeenCalledOnce();
  });

  it("I2. clear releases abort listeners (removeEventListener called)", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    bus.on("ping", () => {}, { signal: ctrl.signal });
    bus.clear();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});

// ---------------------------------------------------------------------------
// H2. dispose — additional edge cases
// ---------------------------------------------------------------------------

describe("H2. dispose — additional edge cases", () => {
  it("H2a. off() after dispose() throws EmitterDisposedError", () => {
    const bus = createEmitter<Events>();
    bus.on("ping", () => {});
    bus.dispose();
    expect(() => bus.off("ping")).toThrow(EmitterDisposedError);
  });

  it("H2b. clear() after dispose() throws EmitterDisposedError", () => {
    const bus = createEmitter<Events>();
    bus.dispose();
    expect(() => bus.clear()).toThrow(EmitterDisposedError);
  });

  it("H2c. unsubscribe function returned by on() is a safe no-op after dispose()", () => {
    const bus = createEmitter<Events>();
    const unsub = bus.on("ping", () => {});
    bus.dispose();
    expect(() => unsub()).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// T02. wildcard-once via on('*', { once }) pin (EVT-T-02)
// ---------------------------------------------------------------------------

describe("T02. wildcard-once via on('*', { once }) pin (EVT-T-02)", () => {
  it("T02a. on('*', h, { once: true }) fires h exactly once as (type, payload)", () => {
    const bus = createEmitter<Events>();
    const calls: Array<[unknown, unknown]> = [];
    bus.on("*", (type, payload) => calls.push([type, payload]), { once: true });
    bus.emit("ping", { n: 1 });
    bus.emit("pong", "hi"); // should NOT fire — once already consumed
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(["ping", { n: 1 }]);
  });

  it("T02b. on('*', h, { once: true }) return value is an unsubscribe that prevents the fire", () => {
    const bus = createEmitter<Events>();
    const fn = vi.fn();
    const off = bus.on("*", fn, { once: true });
    off();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// T03. once("*") — typed wildcard-once overload (EVT-B-02, 0.6.0)
// ---------------------------------------------------------------------------
// 0.6.0 replaces the 0.5.8 compile-time rejection (which could not reject "*"
// on index-signature maps, where it silently resolved to the typed overload)
// with a wildcard overload declared first: once("*", h) is exactly
// on("*", h, { once: true }) for every Events map.

describe("T03. once('*') wildcard overload (EVT-B-02)", () => {
  it("T03a. once('*', (type, payload) => ...) type-checks with type: keyof Events (literal-keyed and default map)", () => {
    // Typed assignments are the compile-time assertions (`pnpm typecheck`
    // covers test/): they fail if `type` were `unknown`, as it was on the
    // default map before 0.6.0 (the typed overload won and typed the event
    // name as the payload).
    const bus = createEmitter<Events>();
    const off = bus.once("*", (type, payload) => {
      const name: keyof Events = type;
      const value: Events[keyof Events] = payload;
      void [name, value];
    });
    expectTypeOf(off).toEqualTypeOf<() => void>();

    const loose = createEmitter();
    loose.once("*", (type, payload) => {
      const name: keyof Record<string, unknown> = type;
      void [name, payload];
    });
    loose.once("*", (type) => {
      const name: string = type;
      void name;
    });
  });

  it("T03b. once('*', h) fires exactly once, after typed handlers", () => {
    const bus = createEmitter<Events>();
    const order: string[] = [];
    bus.once("*", (type) => order.push(`wild:${type}`));
    bus.on("ping", () => order.push("typed"));
    bus.emit("ping", { n: 99 });
    bus.emit("pong", "ignored");
    expect(order).toEqual(["typed", "wild:ping"]);
  });

  it("T03c. default map: once('*') handler receives (type, payload) at runtime, not the type name as payload", () => {
    const bus = createEmitter();
    const h = vi.fn();
    bus.once("*", h);
    bus.emit("user:login", { id: "alice" });
    bus.emit("user:logout", undefined);
    expect(h).toHaveBeenCalledOnce();
    expect(h).toHaveBeenCalledWith("user:login", { id: "alice" });
  });

  it("T03d. once('*') returns an unsubscribe, is removable by off('*', h), and goes inert before a nested emit re-enters", () => {
    const a = createEmitter<Events>();
    const h1 = vi.fn();
    a.once("*", h1)();
    a.emit("ping", { n: 1 });
    expect(h1).not.toHaveBeenCalled();

    const b = createEmitter<Events>();
    const h2 = vi.fn();
    b.once("*", h2);
    b.off("*", h2);
    b.emit("ping", { n: 1 });
    expect(h2).not.toHaveBeenCalled();

    const c = createEmitter<Events>();
    const calls: string[] = [];
    c.once("*", (type) => calls.push(type));
    c.on("ping", () => c.emit("pong", "nested"));
    c.emit("ping", { n: 1 });
    expect(calls).toEqual(["pong"]);
  });
});

// ---------------------------------------------------------------------------
// T01. off() abort-listener detach spy (EVT-T-01)
// ---------------------------------------------------------------------------
// Guards the rmByUser and flush paths in off(). Existing spy tests cover
// unsub(), clear(), dispose(), wildcard unsub/clear/dispose, and mid-life
// abort. These tests add: off(type, handler) and off(type) without handler.

describe("T01. off() abort-listener detach (EVT-T-01)", () => {
  it("T01a. off(type, handler) with signal — removeEventListener called (rmByUser path)", () => {
    // Regression pin: rmByUser calls e.c?.() which calls sig.removeEventListener.
    // A regression dropping e.c?.() in rmByUser would pass all other tests.
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    const fn = vi.fn();
    bus.on("ping", fn, { signal: ctrl.signal });
    bus.off("ping", fn);
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    // handler must not fire after off
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("T01b. off(type) without handler with signal — removeEventListener called (flush path)", () => {
    // Regression pin: flush() calls e.c?.() for every entry. The off(type)
    // code path calls flush(arr) before deleting from the map.
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    bus.on("ping", fn1, { signal: ctrl.signal });
    bus.on("ping", fn2); // no signal — ensures only the signal handler triggers the spy
    bus.off("ping");
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    bus.emit("ping", { n: 1 });
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).not.toHaveBeenCalled();
  });

  it("T01c. off(type, handler) — only the targeted handler's abort listener detached", () => {
    // Two handlers with signals on the same type; off(type, fn1) must detach
    // only fn1's abort listener, leaving fn2 subscribed.
    const bus = createEmitter<Events>();
    const ctrl1 = new AbortController();
    const ctrl2 = new AbortController();
    const removeSpy1 = vi.spyOn(ctrl1.signal, "removeEventListener");
    const removeSpy2 = vi.spyOn(ctrl2.signal, "removeEventListener");
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    bus.on("ping", fn1, { signal: ctrl1.signal });
    bus.on("ping", fn2, { signal: ctrl2.signal });
    bus.off("ping", fn1);
    expect(removeSpy1).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(removeSpy2).not.toHaveBeenCalled();
    bus.emit("ping", { n: 1 });
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// R01. dispose/clear typed array truncation (EVT-R-01)
// ---------------------------------------------------------------------------
// Mirror of the wildcard `w.length = 0` treatment: after dispose() or
// off(type), the typed handler array referenced by any retained unsubscribe
// closure must be truncated to length 0, so a retained unsubscribe finds
// nothing to splice and no phantom entry stays reachable.

describe("R01. Typed array truncation after dispose/off (EVT-R-01)", () => {
  it("R01a. dispose() truncates typed handler array to length 0 (retained unsub sees empty arr)", () => {
    // After purge(), arr.length === 0; a retained unsub's arr.indexOf returns -1
    // because the array is both flushed and truncated.
    const bus = createEmitter<Events>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    bus.on("ping", fn1);
    const unsub2 = bus.on("ping", fn2);
    // Dispose: purge should flush + truncate typed arrays.
    bus.dispose();
    // unsub2 still holds a ref to the internal arr. If arr.length > 0, the
    // sibling fn1's entry is still reachable. The truncation (a.length = 0)
    // makes it unreachable. We verify: calling unsub2 must not throw AND
    // must not cause fn1 to fire (no phantom call via residual arr entry).
    expect(() => unsub2()).not.toThrow();
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).not.toHaveBeenCalled();
  });

  it("R01b. dispose() typed array length is 0 — three retained unsubs all safe, no phantom fires", () => {
    const bus = createEmitter<Events>();
    const handlers = [vi.fn(), vi.fn(), vi.fn()];
    const unsubs = handlers.map((h) => bus.on("ping", h));
    bus.dispose();
    for (const unsub of unsubs) {
      expect(() => unsub()).not.toThrow();
    }
    for (const h of handlers) {
      expect(h).not.toHaveBeenCalled();
    }
  });

  it("R01c. off(type) without handler truncates typed array to length 0 (retained unsub safe)", () => {
    // Regression pin for the off(type) flush path: arr.length = 0 must mirror
    // the wildcard path. After off("ping"), the retained unsub closures hold
    // a ref to the now-truncated array; arr.indexOf returns -1 and splice is
    // a no-op — no phantom entries, no throw.
    const bus = createEmitter<Events>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    const unsub1 = bus.on("ping", fn1);
    const unsub2 = bus.on("ping", fn2);
    bus.off("ping");
    // arr is truncated; both unsubs must be safe no-ops.
    expect(() => unsub1()).not.toThrow();
    expect(() => unsub2()).not.toThrow();
    // Re-subscribe: fresh array; no phantom entries from old arr.
    const fn3 = vi.fn();
    bus.on("ping", fn3);
    bus.emit("ping", { n: 1 });
    expect(fn3).toHaveBeenCalledOnce();
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).not.toHaveBeenCalled();
  });

  it("R01d. dispose() releases typed abort listeners; retained unsub is length-0 safe", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    const fn = vi.fn();
    const unsub = bus.on("ping", fn, { signal: ctrl.signal });
    bus.dispose();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(() => unsub()).not.toThrow();
    expect(fn).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// C2. once regression — handler removed even when it throws
// ---------------------------------------------------------------------------

describe("C2. once regression — removed on throw", () => {
  it("C2a. typed once handler that throws is removed; does not re-fire on next emit", () => {
    const bus = createEmitter<Events>({ captureHandlerErrors: true });
    let callCount = 0;
    bus.once("ping", () => {
      callCount++;
      throw new Error("once-throws");
    });
    bus.emit("ping", { n: 1 });
    expect(callCount).toBe(1);
    bus.emit("ping", { n: 2 });
    // must not fire again — once semantics hold even when handler threw
    expect(callCount).toBe(1);
  });

  it("C2b. wildcard once handler that throws is removed; does not re-fire on next emit", () => {
    const bus = createEmitter<Events>({ captureHandlerErrors: true });
    let callCount = 0;
    bus.on(
      "*",
      () => {
        callCount++;
        throw new Error("wild-once-throws");
      },
      { once: true },
    );
    bus.emit("ping", { n: 1 });
    expect(callCount).toBe(1);
    bus.emit("pong", "hi");
    // must not fire again
    expect(callCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// J. Type-level smoke
// ---------------------------------------------------------------------------

describe("J. Type-level smoke", () => {
  it("J1. createEmitter<Events>() infers payload type from event key", () => {
    const bus = createEmitter<Events>();
    // The on overload infers payload from the key — type-level check only.
    expectTypeOf(bus.on).toBeFunction();
    // handler for "ping" should receive { n: number }
    type PingHandler = EventHandler<{ n: number }>;
    expectTypeOf(bus.on<"ping">)
      .parameter(1)
      .toMatchTypeOf<PingHandler>();
  });

  it("J2. wildcard handler typed as <K extends keyof Events>(type, payload) => void", () => {
    const bus = createEmitter<Events>();
    type WH = WildcardHandler<Events>;
    expectTypeOf(bus.on).toBeFunction();
    // A wildcard handler parameter should satisfy WildcardHandler<Events>
    const _wh: WH = (_type, _payload) => {};
    void _wh;
    // Verify the Emitter interface exposes wildcard on() overload
    expectTypeOf<Emitter<Events>["on"]>().toBeFunction();
  });
});

// ---------------------------------------------------------------------------
// K. Extra coverage (EmitterError, wildcard signal, wildcard clear cleanup)
// ---------------------------------------------------------------------------

describe("K. Extra coverage", () => {
  it("K1. EmitterError has correct name", () => {
    const e = new EmitterError("test");
    expect(e.name).toBe("EmitterError");
    expect(e).toBeInstanceOf(Error);
  });

  it("K0. no-op unsubscribe from pre-aborted signal is callable", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    ctrl.abort();
    const unsub = bus.on("ping", () => {}, { signal: ctrl.signal });
    // The returned function is a no-op; calling it must not throw.
    expect(() => unsub()).not.toThrow();
  });

  it("K2. wildcard on with signal — abort removes wildcard handler", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const fn = vi.fn();
    bus.on("*", fn, { signal: ctrl.signal });
    ctrl.abort();
    bus.emit("ping", { n: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("K3. wildcard on with signal — removeEventListener called on manual unsub", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    const unsub = bus.on("*", () => {}, { signal: ctrl.signal });
    unsub();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("K4. clear() releases wildcard abort listeners", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    bus.on("*", () => {}, { signal: ctrl.signal });
    bus.clear();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("K5. dispose() releases wildcard abort listeners", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    const removeSpy = vi.spyOn(ctrl.signal, "removeEventListener");
    bus.on("*", () => {}, { signal: ctrl.signal });
    bus.dispose();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});

// ---------------------------------------------------------------------------
// C6. Map key pruning — empty arrays must not persist after last handler removed
// ---------------------------------------------------------------------------
// The internal typed Map `t` should never retain a key whose handler array has
// drained to length 0.  High-cardinality / churning event names (e.g. entity
// UUIDs) otherwise accumulate unbounded empty entries; every emit() pays a Map
// lookup over a growing key set.
//
// `t` is closure-private. A minimal test-only observation seam (`_mapSize`)
// is added to the concrete object returned by `createEmitter` (not the public
// Emitter interface) to expose `t.size` — the number of distinct typed event
// keys currently retained in the Map.  Tests cast via `{ _mapSize: number }`.
//
// FIX expected: after the last handler for a key is removed (via either the
// on() unsub return fn OR off(type, handler)), the Map entry MUST be deleted.

type WithMapSize = { _mapSize: number };

describe("C6. Map key pruning — empty-array entries removed on last unsub (EVT-C-06)", () => {
  it("C6a. on() unsub closure prunes empty key from Map (_mapSize drops to 0)", () => {
    // Subscribe to a dynamic key, then unsubscribe via the on() return fn.
    // After unsub the Map must NOT retain the entry: _mapSize must be 0.
    const bus = createEmitter<Record<string, unknown>>();
    const fn = vi.fn();
    const unsub = bus.on("entity:abc-123", fn);
    expect((bus as unknown as WithMapSize)._mapSize).toBe(1); // key is present
    unsub(); // <- path under test
    // BUG (before fix): _mapSize is still 1 (empty [] retained).
    // FIXED:            _mapSize is 0 (key deleted).
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
    // Behaviour is unchanged — handler must not fire.
    bus.emit("entity:abc-123", undefined);
    expect(fn).not.toHaveBeenCalled();
  });

  it("C6b. off(type, handler) prunes empty key from Map (_mapSize drops to 0) — rmByUser path", () => {
    const bus = createEmitter<Record<string, unknown>>();
    const fn = vi.fn();
    bus.on("entity:def-456", fn);
    expect((bus as unknown as WithMapSize)._mapSize).toBe(1);
    bus.off("entity:def-456", fn); // <- rmByUser path
    // BUG (before fix): _mapSize is still 1.
    // FIXED:            _mapSize is 0.
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
    bus.emit("entity:def-456", undefined);
    expect(fn).not.toHaveBeenCalled();
  });

  it("C6c. bounded Map growth — N unique-key subscribe/unsubscribe cycles leave _mapSize 0", () => {
    // Simulate high-cardinality churning: N unique entity keys each get one
    // subscriber then immediately unsubscribed via the on() return fn.
    // BUG (before fix): _mapSize === N after the loop.
    // FIXED:            _mapSize === 0 after the loop.
    const N = 200;
    const bus = createEmitter<Record<string, unknown>>();
    const keys = Array.from({ length: N }, (_, i) => `entity:${i}`);
    for (const k of keys) {
      const unsub = bus.on(k, () => {});
      unsub();
    }
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
  });

  it("C6d. bounded Map growth — N cycles via off(type, handler) rmByUser path leave _mapSize 0", () => {
    const N = 200;
    const bus = createEmitter<Record<string, unknown>>();
    const keys = Array.from({ length: N }, (_, i) => `entity:${i}`);
    const handlers: (() => void)[] = keys.map(() => () => {});
    for (let i = 0; i < N; i++) {
      bus.on(keys[i]!, handlers[i]!);
      bus.off(keys[i]!, handlers[i]!);
    }
    // BUG (before fix): _mapSize === N.
    // FIXED:            _mapSize === 0.
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
  });

  it("C6e. partial unsub — sibling handler keeps key in Map (_mapSize stays 1)", () => {
    // Two handlers on same key; unsubbing one must NOT prune while sibling remains.
    const bus = createEmitter<Record<string, unknown>>();
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    const unsub1 = bus.on("shared-key", fn1);
    bus.on("shared-key", fn2);
    unsub1(); // fn1 removed but fn2 remains — key must STAY in Map
    expect((bus as unknown as WithMapSize)._mapSize).toBe(1); // still 1 key
    bus.emit("shared-key", undefined);
    expect(fn1).not.toHaveBeenCalled();
    expect(fn2).toHaveBeenCalledOnce();
  });

  it("C6f. stale/double unsub after re-subscribe must NOT delete the live key (idempotency)", () => {
    // Regression: the C6 prune closure captured the array from ga(type) at on()
    // time. ga() mints a NEW array when the key was previously deleted, so a
    // stale double-unsub of the first handler pruned the live re-subscribed key.
    const bus = createEmitter<{ A: number }>();
    const u1 = bus.on("A", () => {});
    u1(); // arr1 empties -> key "A" pruned
    let fired = 0;
    bus.on("A", () => {
      fired++;
    }); // new array now mapped to "A"
    u1(); // stale double-unsub of the first handler — must be a harmless no-op
    bus.emit("A", 1);
    // BUG (before fix): fired === 0 and _mapSize === 0 (live key wrongly deleted).
    // FIXED:            live handler still fires and key "A" remains.
    expect(fired).toBe(1); // live handler must still fire
    expect((bus as unknown as WithMapSize)._mapSize).toBe(1); // key "A" must remain
  });

  it("C6g. AbortSignal removal prunes empty key from Map (plain signal subscription)", () => {
    // Regression: sub() wired the abort listener to its inner rm, which never
    // ran the typed-path prune, so an aborted subscription left an empty [].
    const bus = createEmitter<Record<string, unknown>>();
    const fn = vi.fn();
    const ctrl = new AbortController();
    bus.on("k", fn, { signal: ctrl.signal });
    expect((bus as unknown as WithMapSize)._mapSize).toBe(1);
    ctrl.abort();
    bus.emit("k", undefined);
    expect(fn).not.toHaveBeenCalled();
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
  });

  it("C6h. bounded Map growth — N unique-key subscribe/abort cycles leave _mapSize 0 (plain + once)", () => {
    const N = 100;
    for (const once of [false, true]) {
      const bus = createEmitter<Record<string, unknown>>();
      for (let i = 0; i < N; i++) {
        const c = new AbortController();
        bus.on(`k${i}`, () => {}, { signal: c.signal, once });
        c.abort();
      }
      expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
    }
  });

  it("C6j. a signal whose addEventListener throws leaves no Map key or entry behind", () => {
    // Regression: the typed array was created and mapped before the signal was
    // wired, so a throwing addEventListener left an empty key behind.
    const bus = createEmitter<Record<string, unknown>>();
    const bad = {
      aborted: false,
      addEventListener() {
        throw new Error("no listeners");
      },
      removeEventListener() {},
    } as unknown as AbortSignal;
    expect(() => bus.on("k", () => {}, { signal: bad })).toThrow("no listeners");
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
    // An existing key keeps only its live handler.
    const live = vi.fn();
    const ghost = vi.fn();
    bus.on("k", live);
    expect(() => bus.on("k", ghost, { signal: bad })).toThrow("no listeners");
    bus.emit("k", 1);
    expect(live).toHaveBeenCalledOnce();
    expect(ghost).not.toHaveBeenCalled();
  });

  it("C6i. abort after the key is re-minted must NOT delete the live key", () => {
    const bus = createEmitter<{ A: number }>();
    const c = new AbortController();
    const u1 = bus.on("A", () => {}, { signal: c.signal });
    u1(); // key "A" pruned
    let fired = 0;
    bus.on("A", () => {
      fired++;
    }); // new array now mapped to "A"
    c.abort(); // late abort of the already-removed subscription — must be a no-op
    bus.emit("A", 1);
    expect(fired).toBe(1);
    expect((bus as unknown as WithMapSize)._mapSize).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// V. Argument validation (ai*js 0.6.0 family rule)
// ---------------------------------------------------------------------------
// on()/once() reject a non-function handler with EmitterError before anything
// is registered. Before 0.6.0 it registered silently: emit() then threw a
// bare TypeError (or, under captureHandlerErrors, swallowed it every time).

describe("V. Argument validation", () => {
  const notFunctions: unknown[] = [undefined, null, 42, "handler", {}];

  it.each(notFunctions)("V1. on(type, %j) throws EmitterError and registers nothing", (bad) => {
    const bus = createEmitter<Record<string, unknown>>({ captureHandlerErrors: true });
    expect(() => bus.on("k", bad as () => void)).toThrow(EmitterError);
    expect(() => bus.on("k", bad as () => void)).toThrow(/^aieventjs: handler must be a function$/);
    expect(() => bus.on("*", bad as () => void)).toThrow(EmitterError);
    expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
    const wild = vi.fn();
    bus.on("*", wild);
    bus.emit("k", 1);
    expect(wild).toHaveBeenCalledOnce(); // no stray entry ran before it
  });

  it.each(notFunctions)("V2. once(type, %j) and the wildcard once throw EmitterError", (bad) => {
    const bus = createEmitter<Events>();
    expect(() => bus.once("ping", bad as () => void)).toThrow(EmitterError);
    expect(() => bus.once("*", bad as () => void)).toThrow(EmitterError);
  });

  it("V3. handler is validated before a pre-aborted signal short-circuits registration", () => {
    const bus = createEmitter<Events>();
    const ctrl = new AbortController();
    ctrl.abort();
    expect(() => bus.on("ping", 1 as unknown as () => void, { signal: ctrl.signal })).toThrow(
      EmitterError,
    );
  });

  it("V4. a disposed emitter reports EmitterDisposedError before argument errors", () => {
    const bus = createEmitter<Events>();
    bus.dispose();
    expect(() => bus.on("ping", 1 as unknown as () => void)).toThrow(EmitterDisposedError);
  });

  const notSignals: unknown[] = [
    {},
    1,
    "signal",
    true,
    false,
    0,
    "",
    Number.NaN,
    { addEventListener() {} },
  ];

  it.each(notSignals)(
    "V6. a signal that is not an AbortSignal (%j) throws EmitterError, not a bare TypeError, and registers nothing",
    (bad) => {
      const bus = createEmitter<Record<string, unknown>>();
      const opts = { signal: bad as AbortSignal };
      expect(() => bus.on("k", () => {}, opts)).toThrow(EmitterError);
      expect(() => bus.on("k", () => {}, opts)).toThrow(
        /^aieventjs: signal must be an AbortSignal$/,
      );
      expect(() => bus.on("*", () => {}, opts)).toThrow(EmitterError);
      expect((bus as unknown as WithMapSize)._mapSize).toBe(0);
    },
  );

  it("V7. option misuse messages follow the `aieventjs: <subject> must be <constraint>` shape", () => {
    const bus = createEmitter<Events>();
    const cases: Array<() => unknown> = [
      () => bus.on("*", () => {}, { captureErrors: true }),
      () => bus.on("ping", () => {}, { sampleRate: 0.5 }),
      () => bus.on("*", () => {}, { sampleRate: 2 }),
      () => bus.on("ping", () => {}, { throttleMs: Number.POSITIVE_INFINITY }),
    ];
    for (const run of cases) {
      expect(run).toThrow(EmitterError);
      expect(run).toThrow(/^aieventjs: \w+ must be [^.]+$/);
    }
  });

  it("V5. EmitterError.name equals the class name", () => {
    const bus = createEmitter<Events>();
    try {
      bus.on("ping", null as unknown as () => void);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EmitterError);
      expect((err as Error).name).toBe("EmitterError");
    }
  });
});
