# Existing visible English copy

`legacy-visible-literals.json` records existing JSX text and visible JSX attributes when the English catalog was introduced. It is an exception baseline, not a translation catalog.

New product copy must use `t(...)` from `@/client/lilka/i18n`, with an English entry in the catalog. The regression test fails on new raw JSX text or `aria-label`, `title`, `placeholder`, `alt`, `label`, or `description` literals. Removing old entries is safe. Do not extend this baseline for new product copy; migrate an old entry to the catalog when editing it. Code/protocol examples and proper names already present are recorded alongside existing English text.

The guard does not infer user-facing semantics of arbitrary runtime values or backend responses. Those remain covered by scoped reviews, the server error catalog, and browser validation.
