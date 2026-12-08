/**
 * Login route — standalone full-page authentication screen.
 *
 * Deliberately decoupled from the public portal chrome (no site header/footer):
 * the root layout renders /login without the SiteHeader/SiteFooter wrappers.
 * The public site exposes no login entry; users reach this page only via the
 * direct /login URL or via the API client's 401 redirect.
 *
 * Visual design: one centered rounded card on a quiet, blurred-primary
 * backdrop. Everything inside is Ant Design native — Form, Form.Item,
 * Input.Password, Alert, Divider, Typography — so validation states, focus
 * rings and loading affordances come from the design system, not from
 * hand-rolled markup.
 */
import * as React from "react";
import { createFileRoute, Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  ArrowLeftOutlined as ArrowLeft,
  ClockCircleOutlined as Clock,
  DeploymentUnitOutlined as Dna,
  LockOutlined as Lock,
  SafetyCertificateOutlined as ShieldCheck,
} from "@ant-design/icons";
import { Alert, Button, Card, Divider, Flex, Form, Input, Typography } from "@/lib/antd";
import { ApiError, request } from "@soymutdb/api-client";
import { Reveal } from "../components/route-motion";
import { brandWordmarkParts, useSiteIdentity } from "../lib/site-identity";
import { safeRedirect } from "../lib/redirect";
import { useSession } from "../lib/session-context";
import { safeExternalUrl } from "../lib/url-safety";

export const Route = createFileRoute("/login")({
  component: LoginComponent,
});

interface LoginResponse {
  access_token: string;
}

interface LoginFormValues {
  email: string;
  password: string;
}

function LoginComponent() {
  const { t, i18n } = useTranslation();
  const { branding } = useSiteIdentity();
  const isZh = i18n.language.toLowerCase().startsWith("zh");
  const brandName = (
    isZh ? branding?.name_zh || branding?.name_en : branding?.name_en || branding?.name_zh
  )?.trim();
  const brandIcon = safeExternalUrl(branding?.icon_url);
  const wordmark = brandName ? brandWordmarkParts(brandName) : null;
  const navigate = useNavigate();
  const { adoptSignIn } = useSession();
  const search = useRouterState({ select: (s) => s.location.search });
  // SAFETY: the router's search is typed as a generic record; the login
  // redirect hint is read as `unknown` and then validated by safeRedirect,
  // so the assertion cannot smuggle an unvalidated value past that check.
  const redirectRaw =
    typeof search === "object" && search !== null
      ? (search as unknown as { redirect?: unknown }).redirect
      : undefined;
  const redirect = safeRedirect(redirectRaw);

  const [submitting, setSubmitting] = React.useState(false);
  const [submissionError, setSubmissionError] = React.useState<string | null>(null);

  const onFinish = async (values: LoginFormValues) => {
    if (submitting) return;
    setSubmitting(true);
    setSubmissionError(null);

    try {
      // Login is deliberately a raw request, not `http.post`: a failed login
      // must not attempt a cookie refresh or emit a global logout event.
      // `withCredentials` accepts the HttpOnly refresh cookie. The success
      // path then goes through `adoptSignIn` so the session state machine —
      // not just the transport — knows a session exists; `useCurrentUser` is
      // gated on that machine, and a bare `setAccessToken` left the portal
      // "anonymous" right after a successful login (no `/auth/me`, BLAST and
      // other account features stayed disabled until a full reload).
      const session = await request<LoginResponse>("/auth/login", {
        method: "POST",
        json: { email: values.email.trim(), password: values.password },
        auth: false,
        withCredentials: true,
      });
      if (!session.access_token) throw new Error("Login response omitted access token");

      // adoptSignIn stores the access token, drops the previous account's
      // cached personal data, and flips the session snapshot to
      // authenticated, which is what enables the `/auth/me` probe.
      await adoptSignIn(session.access_token);
      await navigate({ to: redirect });
    } catch (error) {
      setSubmissionError(
        error instanceof ApiError && (error.status === 401 || error.status === 403)
          ? t("loginPage.invalidCredentials")
          : t("loginPage.loginUnavailable"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      {/* Quiet backdrop: two blurred primary blooms, decorative only. */}
      <div className="pointer-events-none absolute -left-32 top-0 size-96 rounded-full bg-primary/10 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-40 -right-24 size-96 rounded-full bg-primary/10 blur-3xl" aria-hidden />

      <Reveal variant="fade-up" className="relative w-full max-w-md">
        <Card className="shadow-sm">
          <Flex vertical align="center" gap="small">
            <Link
              to="/"
              className="flex items-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {brandIcon ? (
                <img
                  src={brandIcon}
                  alt=""
                  aria-hidden
                  className="size-9 rounded-lg bg-primary object-contain p-1"
                />
              ) : (
                <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Dna className="size-5" aria-hidden />
                </span>
              )}
              <span className="font-display text-lg font-semibold tracking-tight">
                {wordmark ? (
                  <>
                    {wordmark.before}
                    {wordmark.accent ? <span className="text-primary">{wordmark.accent}</span> : null}
                    {wordmark.after}
                  </>
                ) : (
                  <>
                    {t("brand.soy")}
                    <span className="text-primary">{t("brand.mut")}</span>
                    {t("brand.db")}
                  </>
                )}
              </span>
            </Link>
            <p className="eyebrow">{t("loginPage.welcomeBack")}</p>
          </Flex>

          <Typography.Title className="text-center">{t("loginPage.title")}</Typography.Title>
          <p className="text-center text-sm text-muted-foreground">{t("loginPage.subtitle")}</p>

          <Form<LoginFormValues>
            layout="vertical"
            requiredMark={false}
            disabled={submitting}
            onFinish={(values) => void onFinish(values)}
          >
            <Form.Item
              name="email"
              label={t("auth.email")}
              rules={[
                { required: true, message: t("loginPage.emailRequired") },
                { type: "email", message: t("loginPage.emailInvalid") },
              ]}
            >
              <Input
                data-testid="login-email"
                type="email"
                autoComplete="email"
                placeholder={t("loginPage.emailPlaceholder")}
              />
            </Form.Item>
            <Form.Item
              name="password"
              label={t("auth.password")}
              rules={[{ required: true, message: t("loginPage.passwordRequired") }]}
            >
              <Input.Password data-testid="login-password" autoComplete="current-password" />
            </Form.Item>

            {submissionError ? (
              <Form.Item>
                <Alert type="error" showIcon title={submissionError} />
              </Form.Item>
            ) : null}

            <Form.Item className="mb-0">
              <Button
                block
                type="primary"
                size="large"
                htmlType="submit"
                aria-busy={submitting}
                loading={submitting}
              >
                {t("auth.loginButton")}
              </Button>
            </Form.Item>
          </Form>

          <p className="mt-4 text-center text-xs text-muted-foreground">
            {t("loginPage.redirectNotice")}
          </p>

          <Divider className="my-5" />

          <ul className="flex flex-col gap-2 text-xs text-muted-foreground">
            {SECURE_NOTES.map((n) => {
              const Icon = n.icon;
              return (
                <li key={n.key} className="flex items-center gap-2">
                  <Icon className="size-3.5" aria-hidden />
                  {t(`loginPage.${n.key}`)}
                </li>
              );
            })}
          </ul>
        </Card>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          <Link
            to="/"
            className="link-underline inline-flex items-center gap-1.5 font-medium text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            {t("loginPage.backHome")}
          </Link>
        </p>
      </Reveal>
    </div>
  );
}

const SECURE_NOTES: ReadonlyArray<{ key: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: "secureNote", icon: Lock },
  { key: "twoFactorHint", icon: ShieldCheck },
  { key: "sessionNote", icon: Clock },
];
