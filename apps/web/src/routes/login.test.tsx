import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({
  navigate: vi.fn(),
  redirect: "/genes\u007f",
  adoptSignIn: vi.fn(async (token: string) => {
    runtime.token = token;
  }),
  token: null as string | null,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => runtime.navigate,
  useRouterState: () => ({ redirect: runtime.redirect }),
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined }),
}));
vi.mock("@soymutdb/api-client", () => ({ ApiError: class extends Error {}, request: async () => ({ access_token: "token" }) }));
vi.mock("../lib/session-context", () => ({
  useSession: () => ({ adoptSignIn: runtime.adoptSignIn }),
}));
vi.mock("react-i18next", async () => (await import("../test/mocks")).mockTranslation);
vi.mock("../components/route-motion", () => ({
  TextReveal: () => null,
  Reveal: ({ children }: { children: React.ReactNode }) => children,
  Stagger: ({ children }: { children: React.ReactNode }) => children,
}));
import { Route } from "./login";
const Page = (Route.options as { component: React.ComponentType }).component;
afterEach(cleanup);
it("uses the shared redirect guard to reject DEL in a post-login path", async () => {
  render(<Page />);
  // The form is Ant Design native: submit runs validation first, so the
  // fields must hold valid values before onFinish can fire.
  fireEvent.change(screen.getByTestId("login-email"), { target: { value: "user@example.org" } });
  fireEvent.change(screen.getByTestId("login-password"), { target: { value: "hunter2" } });
  fireEvent.submit(screen.getByTestId("login-email").closest("form")!);
  // A successful login must be adopted by the session state machine before
  // navigating: `useCurrentUser` is gated on that machine, so a bare token
  // write left the portal "anonymous" right after sign-in.
  await waitFor(() => expect(runtime.adoptSignIn).toHaveBeenCalledWith("token"));
  await waitFor(() => expect(runtime.navigate).toHaveBeenCalledWith({ to: "/" }));
  expect(runtime.navigate).toHaveBeenCalledTimes(1);
});
