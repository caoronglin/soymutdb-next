import { flattenCmd } from "./cmd";
import type {
  CancellableEffect,
  Cmd,
  EffectInterpreter,
  MvuProgram,
  MvuStore,
  Sub,
} from "./types";

function extractCancelKey(effect: unknown): string | undefined {
  if (typeof effect === "object" && effect !== null && "cancelKey" in effect) {
    const candidate = (effect as CancellableEffect).cancelKey;
    return typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
  }
  return undefined;
}

/**
 * Create a deterministic MVU store managing state, FIFO message dispatch,
 * keyed subscriptions, and cancellable effect execution.
 */
export function createMvuStore<Flags, Model, Msg, Effect>(
  program: MvuProgram<Flags, Model, Msg, Effect>,
  interpreter: EffectInterpreter<Effect, Msg>,
  flags: Flags,
): MvuStore<Model, Msg> {
  const [initialModel, initialCmd] = program.init(flags);
  let model = initialModel;
  let disposed = false;
  let processing = false;

  const queue: Msg[] = [];
  const listeners = new Set<() => void>();
  const activeControllers = new Set<AbortController>();
  const keyedControllers = new Map<string, AbortController>();
  const activeSubs = new Map<string, () => void>();

  const notify = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const syncSubscriptions = (currentModel: Model) => {
    if (disposed) return;
    const desired = program.subscriptions ? program.subscriptions(currentModel) : [];
    const desiredByKey = new Map<string, Sub<Msg>>();
    for (const sub of desired) {
      if (!desiredByKey.has(sub.key)) {
        desiredByKey.set(sub.key, sub);
      }
    }

    for (const [key, stop] of [...activeSubs.entries()]) {
      if (!desiredByKey.has(key)) {
        activeSubs.delete(key);
        stop();
      }
    }

    for (const [key, sub] of desiredByKey.entries()) {
      if (!activeSubs.has(key) && !disposed) {
        const stop = sub.start(dispatch);
        if (disposed) {
          stop();
        } else {
          activeSubs.set(key, stop);
        }
      }
    }
  };

  const runCmd = (cmd: Cmd<Effect>) => {
    if (disposed) return;
    const effects = flattenCmd(cmd);
    for (const effect of effects) {
      if (disposed) break;
      const cancelKey = extractCancelKey(effect);
      if (cancelKey !== undefined) {
        const previous = keyedControllers.get(cancelKey);
        if (previous) {
          previous.abort();
          activeControllers.delete(previous);
          keyedControllers.delete(cancelKey);
        }
      }

      const controller = new AbortController();
      activeControllers.add(controller);
      if (cancelKey !== undefined) {
        keyedControllers.set(cancelKey, controller);
      }

      const cleanupController = () => {
        activeControllers.delete(controller);
        if (cancelKey !== undefined && keyedControllers.get(cancelKey) === controller) {
          keyedControllers.delete(cancelKey);
        }
      };

      try {
        const result = interpreter(effect, {
          dispatch: (nextMsg) => {
            if (!disposed && !controller.signal.aborted) {
              dispatch(nextMsg);
            }
          },
          signal: controller.signal,
        });
        if (result && typeof (result as Promise<void>).then === "function") {
          void Promise.resolve(result).finally(cleanupController);
        } else {
          cleanupController();
        }
      } catch (error) {
        cleanupController();
        throw error;
      }
    }
  };

  const dispatch = (msg: Msg): void => {
    if (disposed) return;
    queue.push(msg);
    if (processing) return;
    processing = true;
    try {
      while (queue.length > 0 && !disposed) {
        const next = queue.shift() as Msg;
        const [nextModel, cmd] = program.update(model, next);
        const changed = !Object.is(nextModel, model);
        model = nextModel;
        if (changed) {
          notify();
          syncSubscriptions(model);
        }
        runCmd(cmd);
      }
    } finally {
      processing = false;
    }
  };

  syncSubscriptions(model);
  runCmd(initialCmd);

  return {
    getSnapshot: () => model,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      queue.length = 0;
      listeners.clear();
      for (const stop of activeSubs.values()) {
        stop();
      }
      activeSubs.clear();
      for (const controller of [...activeControllers]) {
        controller.abort();
      }
      activeControllers.clear();
      keyedControllers.clear();
    },
  };
}

/** Synchronous pure test harness for `init`/`update` without React or DOM. */
export interface MvuTestHarness<Model, Msg, Effect> {
  readonly model: Model;
  readonly effects: readonly Effect[];
  send(msg: Msg): readonly Effect[];
  drainEffects(): Effect[];
}

/**
 * Create a pure test harness collecting emitted effects per step for
 * deterministic unit testing of MVU `init` and `update` functions.
 */
export function createMvuTestHarness<Flags, Model, Msg, Effect>(
  program: MvuProgram<Flags, Model, Msg, Effect>,
  flags: Flags,
): MvuTestHarness<Model, Msg, Effect> {
  const [initialModel, initialCmd] = program.init(flags);
  let currentModel = initialModel;
  const pendingEffects: Effect[] = [...flattenCmd(initialCmd)];

  return {
    get model() {
      return currentModel;
    },
    get effects() {
      return pendingEffects;
    },
    send(msg: Msg): readonly Effect[] {
      const [nextModel, cmd] = program.update(currentModel, msg);
      currentModel = nextModel;
      const emitted = flattenCmd(cmd);
      pendingEffects.push(...emitted);
      return emitted;
    },
    drainEffects(): Effect[] {
      return pendingEffects.splice(0, pendingEffects.length);
    },
  };
}
