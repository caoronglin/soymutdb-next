import type { Cmd as CmdType } from "./types";

const NONE_CMD: CmdType<never> = Object.freeze({ kind: "none" });

/**
 * Combinators for building and inspecting declarative `Cmd<Effect>` values.
 */
export const Cmd = {
  /** Emit no side effects. */
  none<Effect = never>(): CmdType<Effect> {
    return NONE_CMD as CmdType<Effect>;
  },

  /** Emit a single declarative effect. */
  of<Effect>(effect: Effect): CmdType<Effect> {
    return { kind: "effect", effect };
  },

  /** Combine multiple commands in deterministic execution order. */
  batch<Effect>(...cmds: readonly CmdType<Effect>[]): CmdType<Effect> {
    const nonEmpty = cmds.filter((cmd) => cmd.kind !== "none");
    if (nonEmpty.length === 0) {
      return NONE_CMD as CmdType<Effect>;
    }
    if (nonEmpty.length === 1) {
      return nonEmpty[0];
    }
    return { kind: "batch", cmds: nonEmpty };
  },

  /** Emit an effect only when `condition` is truthy. */
  when<Effect>(condition: boolean, effect: Effect): CmdType<Effect> {
    return condition ? { kind: "effect", effect } : (NONE_CMD as CmdType<Effect>);
  },

  /** Transform effects inside a command tree without altering structure. */
  map<A, B>(cmd: CmdType<A>, transform: (effect: A) => B): CmdType<B> {
    switch (cmd.kind) {
      case "none":
        return NONE_CMD as CmdType<B>;
      case "effect":
        return { kind: "effect", effect: transform(cmd.effect) };
      case "batch":
        return {
          kind: "batch",
          cmds: cmd.cmds.map((item) => Cmd.map(item, transform)),
        };
    }
  },
} as const;

/** Flatten a declarative command tree into an ordered list of effects. */
export function flattenCmd<Effect>(cmd: CmdType<Effect>): Effect[] {
  switch (cmd.kind) {
    case "none":
      return [];
    case "effect":
      return [cmd.effect];
    case "batch": {
      const out: Effect[] = [];
      for (const child of cmd.cmds) {
        out.push(...flattenCmd(child));
      }
      return out;
    }
  }
}
