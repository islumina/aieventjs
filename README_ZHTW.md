# aieventjs

小而嚴格的 typed event emitter，具備 ai*js lifecycle 慣例：`on()` 回傳 unsubscribe、內建 `once`、支援 `AbortSignal`、wildcard handlers，以及可重複呼叫的 `dispose()`。

> **狀態：0.7.2 - 穩定 1.0 軌道 API。** root entry 是公開 API。

## 安裝

```bash
pnpm add aieventjs
```

```ts
import { createEmitter } from "aieventjs";
```

## 快速開始

```ts
type Events = {
  "score/change": { value: number };
  "scene/end": void;
};

const events = createEmitter<Events>();

const off = events.on("score/change", ({ value }) => {
  console.log(value);
});

events.on("*", (type, payload) => console.log(type, payload), { sampleRate: 0.1 });
events.emit("score/change", { value: 10 });
off();
events.dispose();
```

## 核心 API

- `createEmitter<Events>(options?)` 建立 typed emitter。
- `on(type, handler, options?)` 訂閱並回傳 unsubscribe。
- `on("*", wildcard, options?)` 訂閱所有事件，且在 typed handlers 之後呼叫。
- `once(type, handler)` 是 `on(type, handler, { once: true })` 的 shorthand，typed event 與 `"*"` 都適用。
- `off(type, handler?)`、`clear()`、`dispose()` 用不同 scope 移除 handlers。
- `emit(type, payload)` 同步 dispatch，且會先 snapshot handler list。
- Options：`signal`、`once`、typed-only `captureErrors`、wildcard-only `sampleRate`、typed/wildcard `throttleMs`。

## 注意事項

- 預設錯誤策略與 mitt 類似：第一個 throw 的 handler 會中止 dispatch。可用 `captureHandlerErrors` 或單一 handler 的 `captureErrors` 改成吞掉/回報後繼續；回報 callback 收到的事件名稱一律是字串。
- Wildcard handler 收到 `(type, payload)`，不是只有 payload。
- `once("*", handler)` 等同於 `on("*", handler, { once: true })`。
- 在 handler 內巢狀呼叫的 `emit()` 會先同步執行完畢，外層 dispatch 才繼續；外層 dispatch 會略過期間被移除的 handler（unsubscribe、`off`、`clear`、`dispose`、abort），`once` handler 則在第一次呼叫前就失效。
- `throttleMs` 使用 `performance.now()`（單調時鐘），不受系統時間校正影響。
- `sampleRate` 只支援 wildcard。每次 dispatch 時，每個設有 `sampleRate` 的 wildcard 訂閱都會各呼叫一次 `Math.random()`。
- `on()` 與 `once()` 的 handler 必須是函式。JavaScript 呼叫 `on()` 時，可以省略 `signal` 或傳入 `null`、`undefined`。傳入的 signal 必須提供可呼叫的 `addEventListener` 與 `removeEventListener` 方法。參數驗證失敗會在註冊前拋出 `EmitterError`。
- `dispose()` 是永久 teardown；之後 `on`/`once`/`emit`/`off`/`clear` 全部會丟 `EmitterDisposedError`。只有 `dispose()` 本身，以及先前 `on()` 回傳的 unsubscribe 函式，在 dispose 後仍安全地維持 no-op。

## AI Context

- 給 AI agent 的短指南：[`llms.txt`](llms.txt)
- 完整生成內容：[`llms-full.txt`](llms-full.txt)
- 穩定度契約：[`STABILITY.md`](https://github.com/islumina/aieventjs/blob/main/STABILITY.md)
- 目前 review backlog：[`REVIEW.md`](https://github.com/islumina/aieventjs/blob/main/REVIEW.md)
- 版本紀錄：[`CHANGELOG.md`](https://github.com/islumina/aieventjs/blob/main/CHANGELOG.md)

## License

MIT
