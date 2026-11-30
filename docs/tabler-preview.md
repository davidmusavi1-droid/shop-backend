Windows owners should use [the Persian launcher guide](tabler-local-fa.md). Double-click Start-Tabler.cmd in a fresh branch ZIP. It supplies HTTPS loopback, isolated PostgreSQL, local images and synthetic-only editor routes.

# MOTIF Tabler pilot 3.1–3.2

The pilot uses @tabler/core 1.4.0 (MIT), installed as a pinned development dependency.
The package license and copyright stay in node_modules/@tabler/core/LICENSE.
CSS is served locally from the installed package. No third-party scripts or fonts
are requested by the Tabler adapter. This uses the published RTL build.

Run the existing isolated smart-panel test environment, then set
MOTIF_TABLER_PREVIEW=true and open /tabler-preview/. The server refuses this flag
unless the existing loopback database identity and environment guards pass.
Do not enable this flag in production.

## Reuse and boundaries

Both editor DOMs are rendered from their existing HTML at request time. All product
fields, event handlers, session/CSRF logic, pricing, variants, inventory guards,
measurement fields, code validation and image processing retain their existing
modules. The original assets and API contracts are reused verbatim.
The adapter decorates both initial and dynamically created elements with Tabler
classes. The shared MOTIF CSS controls only visual integration. Existing editor
CSS remains for application-specific layout and image interactions.

The product editor retains N/A+/A/B/C, defect checks, trouser and torso measurements,
SINGLE/MULTI variants, prices, stock, image order, edit preservation and draft save.
The dossier editor supplies durable draft, review and approval through the existing
smart-panel store API. Explicit publication stays in the product editor. These are two linked editors. They do
not introduce a new approval rule for the legacy product API. Multi-variant dossier
support remains bounded by the existing smart-panel implementation.

## Validation

CI runs the existing admin browser regression with the Tabler adapter and synthetic
API fixtures, covering mobile/desktop, categories, variants, images and failure recovery.
It also repeats the existing daily dossier integration and browser workflow with the
Tabler routes against the isolated PostgreSQL service and injected storage/provider.
Live providers and production credentials are absent. The synthetic provider exists
only in the test harness. This preview has no automatic research calls.

## Follow-up decision

Unifying the legacy editor and dossier approval lifecycle is a separate business
and API decision for the owner. This pilot preserves both entry points.
A full visual transfer is estimated at 10–20 developer days for one experienced
developer, including replacing remaining bespoke layout, navigation, accessibility,
browser coverage and owner review. Remaining CSS overlap means this is a reusable
integration pilot, not the final visual design. Phases 3.3 and 3.4 require owner direction.
