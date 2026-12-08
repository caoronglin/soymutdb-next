/**
 * PortalSearchBox — the single identifier search entry.
 *
 * Shared by the home hero and the `/genes` browse page so both surfaces present
 * exactly one search affordance with identical behaviour: submitting navigates
 * to the global search route with `q`, which keeps the result view shareable and
 * URL-addressable (`public-web-layout` design: results are parameterised).
 *
 * antd's `Input` does not forward `data-testid` to the DOM, so the handle lives
 * on the wrapper and the field is labelled through `aria-label`.
 */
import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { SearchOutlined } from "@ant-design/icons";
import { Button, Input } from "@/lib/antd";

export interface PortalSearchBoxProps {
  /** Vertical scale; the hero and the browse page differ only in emphasis. */
  size?: "large" | "middle";
  /** Test handle for the wrapper element. */
  testId?: string;
  /** Seed value, e.g. an existing `?q=` when re-rendering a results route. */
  defaultValue?: string;
}

export function PortalSearchBox({
  size = "large",
  testId = "portal-search-box",
  defaultValue = "",
}: PortalSearchBoxProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const helpId = React.useId();
  const [term, setTerm] = React.useState(defaultValue);
  const placeholder = t("home.searchPlaceholder", {
    defaultValue: "基因ID",
  });

  const submit = () => {
    const q = term.trim();
    void navigate({ to: "/search", search: { q: q || undefined } });
  };

  return (
    <form
      role="search"
      data-testid={testId}
      className="mx-auto w-full max-w-2xl"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          size={size}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={placeholder}
          prefix={<SearchOutlined style={{ color: "var(--muted-foreground)" }} />}
          suffix={
            <kbd className="hidden rounded border border-border px-1 text-[10px] text-muted-foreground sm:inline">
              Enter
            </kbd>
          }
          allowClear
          onClear={() => setTerm("")}
          autoComplete="off"
          spellCheck={false}
          maxLength={128}
          style={{ width: "100%", flex: 1, minWidth: 0 }}
          aria-label={placeholder}
          aria-describedby={helpId}
        />
        <Button
          type="primary"
          size={size}
          htmlType="submit"
          icon={<SearchOutlined aria-hidden />}
          data-testid={`${testId}-submit`}
          className="sm:shrink-0"
        >
          {t("home.searchButton")}
        </Button>
      </div>
      <p id={helpId} className="mt-2 text-center text-xs text-muted-foreground sm:text-left">
        {t("home.searchExamples", {
          defaultValue: "Supports gene IDs, chromosome loci, variant IDs and keywords.",
        })}
      </p>
    </form>
  );
}
