# aieventjs Review

Current review state after the 2026-12-14 patch review of 0.7.0.

## Current Known Issues / Backlog

| Priority | Area | Status | Notes |
| --- | --- | --- | --- |
| P3 | Numeric and string spellings of one key on explicit index-signature maps | Documented | Kept as the 1.0 behaviour. For an `Events` map written with an explicit index signature (`{ [k: string]: T }`), `keyof Events` is `string \| number`, so `on("404", h)` and `emit(404, x)` both type-check but are different events at runtime (`h` never fires). Literal-keyed maps and the default `createEmitter()` map are not affected. The emitter keeps the raw key for typed handlers, wildcard handlers and the internal map (only capture callbacks get `String(type)`); coercing every key would change the wildcard `type` argument. |
| P3 | `emit(type)` for `void` payload events | Deferred | `emit("scene/end")` on a `"scene/end": void` event does not type-check (TS2554); callers must write `emit("scene/end", undefined)`. Deferred: an optional-payload `emit` overload is an API addition outside the 0.6.0 decisions; decide it with the 1.0 surface freeze. |
| P2 | Abort state and abort event delivery | Documented | Kept as the 1.0 behaviour. An earlier abort listener can emit before cleanup or block cleanup with `stopImmediatePropagation()`. Following `signal.aborted` independently of event delivery changes which handlers run. |
| P2 | Re-entrant registration of the same typed key | Documented | Kept as the 1.0 behaviour. A `once` getter or signal hook can register a sibling under a fresh key that the outer registration overwrites, stranding its signal listener. Restoring the sibling changes dispatch results. |
| P3 | Abort before signal attachment | Documented | Kept as the 1.0 behaviour. A `once` getter can abort after the initial check but before attachment. Rechecking would suppress callbacks delivered today and could invoke a signal accessor a second time. |
| P3 | Re-entrant signal cleanup during disposal | Documented | Kept as the 1.0 behaviour. A decorated `removeEventListener` that re-enters `dispose()` can recurse until it throws. Marking disposal or entries complete before cleanup changes what the hook observes and how failed teardown can be retried. |
| P3 | Payload-only handlers passed to wildcard overloads | Documented | Kept as the 1.0 behaviour. On `Record<string, Payload>`, both `on("*", fn)` and `once("*", fn)` can accept a predeclared payload handler that receives the event key at runtime. Rejecting it requires a public signature change. |
| P3 | Sampling after removal from a dispatch snapshot | Documented | Kept as the 1.0 behaviour. An inert wildcard can consume a random draw, affecting which later sampled handlers run. Skipping its draw would change seeded sampling results. |
| P3 | Receiver of an ordinary function handler | Documented | Kept as the 1.0 behaviour. Regular subscriptions call the handler with the internal entry as `this`. Once wrappers call it as a plain function. Changing the receiver could break existing handlers. |

## Fixed Summary

- Signal wiring preserves the 0.7.0 truthiness guard after validation, including the legacy HTMLDDA case (`document.all`).
- The factory JSDoc now distinguishes explicit string index signatures from literal event maps.
- The unsubscribe JSDoc distinguishes removing one specific registration from finding the first matching handler.
- The once and throttle JSDoc matches the sample-before-delivery behaviour covered by D1 and D3.
- The bilingual READMEs, stability contract and error JSDoc describe the nullish and structural signal checks.
- Package-local documentation links resolve in the npm archive. The packlist test checks both READMEs and the short LLM index.
- Retained unsubscribe functions release their registration closures on every removal path. A heap regression keeps the returned functions live across manual unsubscribe, abort, once delivery and disposal.
- A failed signal detach leaves the unsubscribe function usable for a retry. Registration rollback retires its handle even if the signal refuses to detach it.
- Signal registration rolls back an abort listener attached before `addEventListener` throws. Cleanup preserves the original error.
- If an abort listener runs or the emitter is disposed during signal attachment, registration releases the pending entry and its signal listener.
- Re-entrancy (0.6.0, ai*js fan-out rule): every removal path (unsubscribe, abort, `off`, `clear`, `dispose`) makes the entry inert, so a dispatch whose snapshot still holds it skips it; nested `emit()` runs depth-first to completion; `once` entries go inert before their first call. Pinned by G5-G10, capture F1 and `prop4`. Breaking: removed handlers used to receive the in-flight event.
- `once("*")` (0.6.0, P3): the `handler: never` rejection overload (which never rejected `"*"` on index-signature maps) is replaced by a wildcard overload declared first; `once("*", h)` equals `on("*", h, { once: true })` for every `Events` map. T03 pins the types and runtime.
- Capture callback key (0.6.0, P3): callbacks receive `String(type)`, so numeric keys arrive as strings and symbol keys no longer make the report vanish; the duplicated sample/throttle gate in `emit()` was hoisted into one `gate()` to pay for it.
- Argument validation (0.6.0 / 0.7.0): `on()` / `once()` throw `EmitterError` for a non-function handler and any non-nullish non-`AbortSignal` `signal` (including falsy values `false`, `0`, `""`, `NaN`, 0.7.0) before anything is registered; `undefined` and `null` remain treated as no signal; option messages use `aieventjs: <subject> must be <constraint>`.
- The typed handler list is mapped only after the signal is wired, so a throwing `addEventListener` leaves no empty map key.
- Package `exports` nest `types` under `import` / `require` with `require.types` at `dist/index.d.cts` (TS1479 fix for `node16` CommonJS); `verify-exports` walks nested conditions.
- `pnpm typecheck` covers `test/` (it inherited `exclude: ["test"]`), so `expectTypeOf` and typed-assignment assertions are enforced.
- Typed and wildcard subscriptions share one code path: `dist/index.js` is 1,062 B gzip (from 1,149 B) under the unchanged 1,150 B budget.
- Map key pruning on unsubscribe, `off(type, handler)` and abort, with an identity guard against stale unsubscribes (0.5.9 / 2026-09-28).
- `null` signal treated like `undefined`; re-entrant `once` never fires twice (2026-09-28).
- Throttle clock is monotonic (`performance.now()`, 0.5.8); a throwing throttled handler still consumes its window; `throttleMs: Infinity` is rejected.
- Wildcard ordering, once cleanup and typed array truncation are covered by tests; README/STABILITY no longer overstate async handler tracking or post-dispose no-ops.

## Closed Without Change

- `on("*", oneParameterHandler)` on the default map: TypeScript already resolves inline handlers to the wildcard overload (the parameter is the event name), so the `on()` overload order needs no change.
- Explicit `{ signal: undefined }` under `exactOptionalPropertyTypes`: `OnOptions` keeps the family and DOM shape `signal?: AbortSignal`; the runtime treats `undefined` and `null` as no signal (E6/E7).

## Verification Baseline

- `pnpm typecheck`
- `pnpm test`
- `pnpm verify:docs`
- `pnpm verify:exports`
- `pnpm verify:llms`
- `pnpm check:size`
- `pnpm prepublishOnly` (all of the above plus lint, coverage thresholds and build)
