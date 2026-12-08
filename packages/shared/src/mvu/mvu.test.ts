import { describe, expect, it, vi } from "vitest";
import {
  Cmd,
  createMvuStore,
  createMvuTestHarness,
  flattenCmd,
  type MvuProgram,
  type Sub,
} from "./index";

type CounterModel = {
  count: number;
  watchTick: boolean;
  lastLoaded: string | null;
};

type CounterMsg =
  | { type: "inc" }
  | { type: "setWatch"; enabled: boolean }
  | { type: "tick" }
  | { type: "load"; query: string }
  | { type: "loaded"; value: string };

type CounterEffect =
  | { kind: "log"; count: number }
  | { kind: "fetch"; query: string; cancelKey: string };

const counterProgram: MvuProgram<number, CounterModel, CounterMsg, CounterEffect> = {
  init(initialCount) {
    return [
      { count: initialCount, watchTick: false, lastLoaded: null },
      Cmd.of({ kind: "log", count: initialCount }),
    ];
  },
  update(model, msg) {
    switch (msg.type) {
      case "inc": {
        const count = model.count + 1;
        return [{ ...model, count }, Cmd.of({ kind: "log", count })];
      }
      case "setWatch":
        return [{ ...model, watchTick: msg.enabled }, Cmd.none()];
      case "tick":
        return [{ ...model, count: model.count + 10 }, Cmd.none()];
      case "load":
        return [
          model,
          Cmd.of({ kind: "fetch", query: msg.query, cancelKey: "search" }),
        ];
      case "loaded":
        return [{ ...model, lastLoaded: msg.value }, Cmd.none()];
    }
  },
  subscriptions(model): readonly Sub<CounterMsg>[] {
    if (!model.watchTick) return [];
    return [
      {
        key: "ticker",
        start: (dispatch) => {
          dispatch({ type: "tick" });
          return () => {};
        },
      },
    ];
  },
};

describe("MVU Cmd combinators", () => {
  it("flattens nested batch, when, and map commands in order", () => {
    const cmd = Cmd.batch(
      Cmd.none(),
      Cmd.of(1),
      Cmd.when(false, 2),
      Cmd.when(true, 3),
      Cmd.map(Cmd.batch(Cmd.of(4), Cmd.of(5)), (n) => n * 10),
    );
    expect(flattenCmd(cmd)).toEqual([1, 3, 40, 50]);
  });
});

describe("createMvuTestHarness", () => {
  it("records init and update transitions purely without DOM or interpreter", () => {
    const harness = createMvuTestHarness(counterProgram, 5);
    expect(harness.model.count).toBe(5);
    expect(harness.drainEffects()).toEqual([{ kind: "log", count: 5 }]);

    const emitted = harness.send({ type: "inc" });
    expect(harness.model.count).toBe(6);
    expect(emitted).toEqual([{ kind: "log", count: 6 }]);
    expect(harness.drainEffects()).toEqual([{ kind: "log", count: 6 }]);
  });
});

describe("createMvuStore", () => {
  it("processes synchronous re-entrant dispatches in FIFO order", () => {
    const observedCounts: number[] = [];
    const store = createMvuStore(
      counterProgram,
      (effect, ctx) => {
        if (effect.kind === "log") {
          observedCounts.push(effect.count);
          if (effect.count === 1) {
            ctx.dispatch({ type: "inc" });
          }
        }
      },
      0,
    );

    const listener = vi.fn();
    store.subscribe(listener);
    store.dispatch({ type: "inc" });

    expect(store.getSnapshot().count).toBe(2);
    expect(observedCounts).toEqual([0, 1, 2]);
    expect(listener).toHaveBeenCalledTimes(2);
    store.dispose();
  });

  it("aborts superseded keyed effects and ignores late dispatches after abort or dispose", async () => {
    const signals: AbortSignal[] = [];
    const resolvers: Array<() => void> = [];

    const store = createMvuStore(
      counterProgram,
      (effect, ctx) => {
        if (effect.kind === "fetch") {
          signals.push(ctx.signal);
          return new Promise<void>((resolve) => {
            resolvers.push(() => {
              ctx.dispatch({ type: "loaded", value: effect.query });
              resolve();
            });
          });
        }
      },
      0,
    );

    store.dispatch({ type: "load", query: "first" });
    expect(signals[0].aborted).toBe(false);

    store.dispatch({ type: "load", query: "second" });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // Late resolution from the aborted first request must not update state.
    resolvers[0]();
    await Promise.resolve();
    expect(store.getSnapshot().lastLoaded).toBeNull();

    // Disposing aborts the active second request and tears down subscriptions.
    const stopSpy = vi.fn();
    const subProgram: MvuProgram<null, { active: boolean }, { type: "off" }, never> = {
      init: () => [{ active: true }, Cmd.none()],
      update: (m) => [{ ...m, active: false }, Cmd.none()],
      subscriptions: (m) =>
        m.active ? [{ key: "s1", start: () => stopSpy }] : [],
    };
    const subStore = createMvuStore(subProgram, () => {}, null);
    expect(stopSpy).not.toHaveBeenCalled();
    subStore.dispatch({ type: "off" });
    expect(stopSpy).toHaveBeenCalledTimes(1);

    store.dispose();
    expect(signals[1].aborted).toBe(true);
    resolvers[1]();
    await Promise.resolve();
    expect(store.getSnapshot().lastLoaded).toBeNull();
    subStore.dispose();
  });
});
