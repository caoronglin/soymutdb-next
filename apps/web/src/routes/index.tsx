import { createFileRoute } from "@tanstack/react-router";
import { AntdHome } from "../components/home/antd-home";

function HomeRouteComponent() {
  return <AntdHome />;
}

export const Route = createFileRoute("/")({
  component: HomeRouteComponent,
});