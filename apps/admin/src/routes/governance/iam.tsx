import { GovernanceFeature } from "../../features/governance";

/** IAM — users, roles and organizations. */
export function IamPage() {
  return <GovernanceFeature module="iam" />;
}
