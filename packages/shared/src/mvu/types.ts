/**
 * Framework-neutral Model-View-Update (MVU) core contracts.
 *
 * Strictly zero UI-framework, DOM, or transport dependencies: pure data
 * structures for deterministic state transitions, declarative commands, keyed
 * subscriptions, and cancellable side-effect interpreters.
 */

/** Synchronous or asynchronous message dispatcher. */
export type Dispatch<Msg> = (msg: Msg) => void;

/**
 * Declarative description of side effects emitted by `init` or `update`.
 *
 * Reducers NEVER execute I/O directly; they return `[nextModel, cmd]` and let
 * the MVU runtime forward each effect to the injected interpreter.
 */
export type Cmd<Effect> =
  | { readonly kind: "none" }
  | { readonly kind: "effect"; readonly effect: Effect }
  | { readonly kind: "batch"; readonly cmds: readonly Cmd<Effect>[] };

/**
 * Declarative keyed subscription (timers, event streams, window listeners).
 *
 * When `subscriptions(model)` returns a changed key set, the runtime starts
 * newly active subscriptions and tears down removed ones automatically.
 */
export interface Sub<Msg> {
  readonly key: string;
  readonly start: (dispatch: Dispatch<Msg>) => () => void;
}

/** Return tuple of `init` and `update`: pure next model + declarative command. */
export type UpdateResult<Model, Effect> = readonly [Model, Cmd<Effect>];

/**
 * Complete specification of an MVU feature module.
 *
 * `init` and `update` MUST remain pure and synchronous. All I/O belongs in the
 * `EffectInterpreter` supplied at runtime.
 */
export interface MvuProgram<Flags, Model, Msg, Effect> {
  init(flags: Flags): UpdateResult<Model, Effect>;
  update(model: Model, msg: Msg): UpdateResult<Model, Effect>;
  subscriptions?: (model: Model) => readonly Sub<Msg>[];
}

/** Execution context provided to an effect interpreter. */
export interface EffectContext<Msg> {
  readonly dispatch: Dispatch<Msg>;
  readonly signal: AbortSignal;
}

/** Interpreter executing effects produced by `init` and `update`. */
export type EffectInterpreter<Effect, Msg> = (
  effect: Effect,
  ctx: EffectContext<Msg>,
) => void | Promise<void>;

/** Optional structural contract allowing stale in-flight effect cancellation. */
export interface CancellableEffect {
  readonly cancelKey?: string;
}

/** Live MVU runtime handle compatible with React's `useSyncExternalStore`. */
export interface MvuStore<Model, Msg> {
  getSnapshot(): Model;
  subscribe(listener: () => void): () => void;
  dispatch: Dispatch<Msg>;
  dispose(): void;
}
