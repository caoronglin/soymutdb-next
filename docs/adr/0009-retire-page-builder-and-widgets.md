# ADR-0009: retire the page builder and the widget system

Status: accepted

Update (2026-10-18): the "Vue portal" wording records the state when this ADR was
written. The public portal is now React 19 (Vue is fully retired); the decision
is unchanged — the page builder and widget system are retired either way, and
the React admin has no page-builder/widget routes.
Context: the React portal composed its public pages from `page_definitions`
(a stored component tree) and rendered widgets in named slots. Publishing
content therefore meant authoring a page definition, and the admin console
carried a page-builder editor, a widget registry, a widget editor, a layout
editor, a preview route and a health page to support that.

The Vue portal does not consume either: it renders fixed, tested routes
(gene/mutant/variant/analytics/…), and its content comes from the records
(news, publications) and the settings-driven site sections (about/home/footer).
After the cutover, `page_definitions` and the widget registry had exactly one
consumer left — the admin's own preview.

Decision: the page builder and the widget system are retired from the admin
console. Their tables and API endpoints remain (deleting stored data is a
separate, audited migration), but nothing in the product reads or writes them
any more.

Consequences:

* an operator can no longer compose a public page from components. Adding a
  route is a code change with a test, which is what the database-first contract
  asks for: "marketing or editorial content may support these workflows but must
  not displace them".
* the admin console loses the page-builder, widget, layout and widget-health
  routes together with their editors. That removes a large surface that had one
  consumer.
* the `page_definitions` / widget rows and their endpoints stay until a follow-up
  migration decides what to do with the stored definitions. This ADR does not
  authorise deleting them.
* if a CMS-style page composer is wanted later, it should be designed against the
  Vue portal's needs and re-introduce its own authoring surface, not restored
  from the React implementation.

## Status amendment — 2026-11-20: the retirement is not complete

This ADR's decision stands, but the code still contradicts part of it, and the
drift had been invisible because each half looked deliberate on its own. Measured
on the current tree:

| Surface | This ADR says | The tree actually has |
| --- | --- | --- |
| `apps/admin` navigation | the page-builder route is gone | `/page-builder` is still in the sidebar (`components/admin-sidebar.tsx`) |
| `apps/web` renderer | the portal no longer composes a page from components | `routes/index.tsx` still mounts `PageDefinitionRenderer` |
| `apps/api` widgets | the widget routes are gone | `app/widgets/router.py` still serves eight `/admin/widgets*` endpoints, mounted from `app/main.py` |

Until one direction is chosen and implemented, a reader of this ADR cannot tell
whether the composer is retired or merely undocumented, and the portal can render
a page the admin console still lets an operator author. That is the split this
amendment records rather than hides.

**Decision required (not taken here):** either finish the retirement — remove the
sidebar entry, the renderer mount and the widget router, with the stored
`page_definitions` rows kept per the paragraph above — or amend this ADR to
"controlled retention" and state what the composer is still for. Removing working
code without that call would be a product decision made by an engineering
convenience, which is exactly what this ADR was written to prevent.
