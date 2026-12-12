# Tabler preview implementation

The preview route alone adapts the existing product editor. Public admin assets,
business routes, API contracts and database models are unchanged.

The isolated renderer loads Tabler RTL 1.4.0 and its Bootstrap bundle, applies
native navbar, offcanvas, cards, table, button, form and Steps classes, and serves
view-adapted copies of admin.js and admin-fields.js. Source adaptations are confined
to view creation and render completion. Business handlers keep their original
closures and DOM node references. Product actions are moved into table cells.
Dynamic legacy views use explicit render hooks. A narrow observer remains for
the existing dossier renderer's root only.

theme.js sets data-bs-theme before CSS loads. The default is dark, with navy
surfaces and blue primary tokens. Only light/dark values are accepted from
tabler-theme localStorage. Storage denial falls back to an in-memory choice.
The vendor CSS and Bootstrap behavior are reused without modification.

The final-approval entry opens the existing linked dossier UI. It is disabled
until that flow is available. It does not add a product approval state.
Publication keeps the existing validation and dialog.

Original application CSS remains for garment, image and dossier behavior.
Preview rules map legacy surfaces to Tabler tokens and use row/column classes.

Use the Windows launcher in tabler-local-fa.md. It remains loopback-only.
No migration or production release is part of this change.
