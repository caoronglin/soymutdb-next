import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createMvuStore,
  type Dispatch,
  type EffectInterpreter,
  type MvuProgram,
  type MvuStore,
} from "@soymutdb/shared/mvu";

export interface UseMvuResult<Model, Msg> {
  readonly model: Model;
  readonly dispatch: Dispatch<Msg>;
}

/**
 * React 19 adapter for a strict Model-View-Update (MVU) program.
 *
 * Uses `useSyncExternalStore` for tear-free state subscription and preserves
 * StrictMode safety by recreating the store cleanly and re-subscribing when
 * re-mounted after effect cleanup.
 */
export function useMvu<Flags, Model, Msg, Effect>(
  program: MvuProgram<Flags, Model, Msg, Effect>,
  interpreter: EffectInterpreter<Effect, Msg>,
  flags: Flags,
): UseMvuResult<Model, Msg> {
  const interpreterRef = useRef(interpreter);
  interpreterRef.current = interpreter;

  const storeRef = useRef<MvuStore<Model, Msg> | null>(null);
  const disposedRef = useRef(false);
  const [, setMountGeneration] = useState(0);

  if (storeRef.current === null || disposedRef.current) {
    disposedRef.current = false;
    storeRef.current = createMvuStore(
      program,
      (effect, ctx) => interpreterRef.current(effect, ctx),
      flags,
    );
  }

  const store = storeRef.current;

  useEffect(() => {
    if (disposedRef.current) {
      disposedRef.current = false;
      storeRef.current = createMvuStore(
        program,
        (effect, ctx) => interpreterRef.current(effect, ctx),
        flags,
      );
      // Force re-render so `useSyncExternalStore` subscribes to the newly created store.
      setMountGeneration((gen) => gen + 1);
    }
    return () => {
      disposedRef.current = true;
      storeRef.current?.dispose();
    };
    // Store instance is scoped to component mount lifecycle; dynamic flag
    // changes are delivered explicitly via `dispatch({ type: "flags/..." })`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const model = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  const dispatch = useCallback<Dispatch<Msg>>((msg) => {
    storeRef.current?.dispatch(msg);
  }, []);

  return {
    model,
    dispatch,
  };
}
