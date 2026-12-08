import { act, cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cmd, type MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "./use-mvu";

afterEach(() => {
  cleanup();
});

type Model = { count: number; status: "idle" | "loading" | "done" };
type Msg = { type: "inc" } | { type: "fetch" } | { type: "fetched" };
type Effect = { kind: "load"; cancelKey: string };

const testProgram: MvuProgram<number, Model, Msg, Effect> = {
  init: (initial) => [{ count: initial, status: "idle" }, Cmd.none()],
  update: (model, msg) => {
    switch (msg.type) {
      case "inc":
        return [{ ...model, count: model.count + 1 }, Cmd.none()];
      case "fetch":
        return [
          { ...model, status: "loading" },
          Cmd.of({ kind: "load", cancelKey: "fetch" }),
        ];
      case "fetched":
        return [{ ...model, status: "done" }, Cmd.none()];
    }
  },
};

function Harness({
  onSignal,
}: {
  onSignal: (signal: AbortSignal, dispatch: (msg: Msg) => void) => Promise<void> | void;
}) {
  const { model, dispatch } = useMvu(
    testProgram,
    (effect, ctx) => {
      if (effect.kind === "load") {
        return onSignal(ctx.signal, ctx.dispatch);
      }
      return undefined;
    },
    10,
  );
  return (
    <div>
      <span data-testid="count">{model.count}</span>
      <span data-testid="status">{model.status}</span>
      <button type="button" onClick={() => dispatch({ type: "inc" })}>
        inc
      </button>
      <button type="button" onClick={() => dispatch({ type: "fetch" })}>
        fetch
      </button>
    </div>
  );
}

describe("useMvu", () => {
  it("updates model synchronously via dispatch and aborts pending async effects on unmount", () => {
    const signals: AbortSignal[] = [];
    const { unmount } = render(
      <React.StrictMode>
        <Harness
          onSignal={(signal) => {
            signals.push(signal);
            return new Promise<void>(() => {});
          }}
        />
      </React.StrictMode>,
    );

    expect(screen.getByTestId("count").textContent).toBe("10");

    act(() => {
      screen.getByText("inc").click();
    });
    expect(screen.getByTestId("count").textContent).toBe("11");

    act(() => {
      screen.getByText("fetch").click();
    });
    expect(screen.getByTestId("status").textContent).toBe("loading");
    expect(signals.length).toBeGreaterThanOrEqual(1);
    expect(signals.at(-1)?.aborted).toBe(false);

    unmount();
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("delivers async interpreter dispatches back into the view", async () => {
    const onSignal = vi.fn((_signal: AbortSignal, dispatch: (msg: Msg) => void) => {
      Promise.resolve().then(() => dispatch({ type: "fetched" }));
    });
    render(<Harness onSignal={onSignal} />);

    await act(async () => {
      screen.getByText("fetch").click();
      await Promise.resolve();
    });
    expect(screen.getByTestId("status").textContent).toBe("done");
  });
});
