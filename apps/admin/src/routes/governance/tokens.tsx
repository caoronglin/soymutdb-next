import { GovernanceFeature } from "../../features/governance";

/** Token administration — issue and revoke API credentials, plaintext shown once. */
export function TokensPage() {
  return <GovernanceFeature module="tokens" />;
}
