/**
 * Front-end RBAC projection for the six governance modules.
 *
 * The server remains the authority: every API route enforces its role with
 * `require_role`. This helper only decides whether the console should show a
 * module and its write controls. Hiding a button is never treated as an
 * authorization decision.
 */

export type GovernanceRole =
  | "administrator"
  | "seed_manager"
  | "blast_manager"
  | "data_manager";

const GRANTS = {
  administrator: [
    "administrator",
    "seed_manager",
    "blast_manager",
    "data_manager",
  ],
  seed_manager: ["seed_manager"],
  blast_manager: ["blast_manager"],
  data_manager: ["data_manager"],
};

export function canManageGovernance(
  effectiveRoles: readonly string[] | undefined,
  required: GovernanceRole,
): boolean {
  if (!effectiveRoles) return false;
  return effectiveRoles.some((role) =>
    (GRANTS[role as GovernanceRole] ?? []).includes(required),
  );
}
