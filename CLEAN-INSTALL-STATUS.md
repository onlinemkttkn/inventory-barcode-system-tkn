# Clean Supabase installation status

Based on main commit `cf4ca485f37873b8da7a31482247271f91ec86ac`.
The current frontend, branding, navigation and PWA assets are retained.

Hosted project: `unkmxnrutpknbkbvtrhe`, Singapore, under `onlinetkn.mkt@gmail.com`.

Completed on 2026-12-12:

- Atomic migration assembled from 49 SQL sources, including the missing base schema and the warehouse prerequisites.
- Frontend contract: 46 tables/views, 103 named RPCs and 115 SELECT queries, including RPC candidate lists.
- 33 database workflow groups on PGlite PostgreSQL with a simulated Supabase Auth schema.
- 33 Chromium pages with mocked Supabase HTTP responses, including login/logout, owner password/PIN setup and the newer warehouse, import and settings pages.
- Local file references, JavaScript syntax, public-key validation and single-client checks pass.
- One public settings file and one shared Supabase client, with public-key validation.
- Discount-aware refunds, duplicate return rejection, stock intake idempotency, protected owner assignment, RLS and least-privilege browser grants.

- Installed the clean baseline and follow-up `20261212113255_hosted_reports.sql` for the current report API, discount totals and Bangkok date ranges. Local and remote history match.
- Created the confirmed Auth account, activated Owner, and verified actual email/password login, access context and dashboard.
- Disabled public signup, kept email/password login enabled, configured redirects and required passwords of at least 12 characters.
- Tested Storage upload/delete through Owner RLS.
- Opened 51 current pages in Chromium against actual hosted Auth and REST APIs, with no JavaScript or API errors.
- Tested hosted receive, duplicate receive, insufficient-stock rejection, issue, adjustment, transfer, count, cashier PIN, POS, discounted returns, shift closing, packing, intake, putaway, whole-box issue and QR reservation. All business test data was rolled back.
- Confirmed zero products, sales, cashier profiles and boxes after rollback, with RLS on every public table.
- Configured the real public frontend settings and verified the release build. Server credentials are excluded from the repository and release bundle.
- Verified the updated PWA worker activates and caches the current public connection settings.
- Added private password setup with actual email/password sign-in verification after saving. Cashier PIN setup is a separate optional step and cannot block saving the login password. No initial password or PIN is published.
- Recovery links open the setup page directly and require an explicit confirmation before consuming the token. Verification stores the session in that browser and removes the token from the address bar.

The owner must save a password through the private onboarding link before normal login. Set a cashier PIN before opening a cashier shift. Recovery links and session tokens must never be committed or included in public documentation.
Camera scanning, physical barcode scanners, printers and the cash drawer still need checks on the actual devices.

Follow `INSTALL-CLEAN.md` for maintenance and fresh installations. Use new migrations for future hosted schema changes.

Typography and catalog update, 2026-12-13:

- Bundled Sarabun (TH Sarabun New) locally, including five weights and italic, with the original OFL license. Screen, print and exported-code text share the font.
- Set a readable screen hierarchy: 16px body/inputs, 14px table/helper text, responsive 24–32px main headings; retained physical receipt/label sizing.
- Removed company/version text beside the desktop and mobile header logos. The category list opens with a total count.
- Applied `20261213025801_restore_standard_categories.sql`: all ten standard categories are active, the original general category and both existing IDs are preserved, and the hosted catalog has eleven entries.
- Verified desktop/mobile views, local font loading and physical label geometry in screen and print media.

Readiness and barcode audit, 2026-12-13:

- All 51 current pages pass against the live Auth/REST APIs. Owner and cashier setup are active.
- Hosted transaction tests also cover PO, supplier, manual import idempotency, members, promotions, voids, held bills, QR claiming and branding settings; test business data was rolled back.
- Fixed combined PNG exports that rescaled barcode/QR pixels and failed digital decoding for some decimal/long SKUs. Native whole-pixel rendering now passes 12 image decodes and real database lookup of the decoded values.
- Printer bridge health passes, but Windows reports the Rongta printer in Error with five queued jobs. Physical printing/scanning/drawer verification remains pending. See `READINESS-AUDIT-20261213.md`.
