# Clean Supabase installation status

Based on main commit `cf4ca485f37873b8da7a31482247271f91ec86ac`.
The current frontend, branding, navigation and PWA assets are retained.

Completed locally:

- Atomic migration assembled from 49 SQL sources, including the missing base schema and the warehouse prerequisites.
- Frontend contract: 46 tables/views, 99 named RPCs and 114 SELECT queries.
- 31 database workflow groups on PGlite PostgreSQL with a simulated Supabase Auth schema.
- 32 Chromium pages with mocked Supabase HTTP responses, including login/logout and the newer warehouse, import and settings pages.
- 1,244 local file references and 94 JavaScript files checked.
- One public settings file and one shared Supabase client, with public-key validation.
- Discount-aware refunds, duplicate return rejection, stock intake idempotency, protected owner assignment, RLS and least-privilege browser grants.

Not completed:

- A hosted Supabase project has not been created or modified.
- No real Auth login, Storage upload, camera, printer or cash drawer has been tested.
- The empty public connection settings deliberately prevent login and release builds until the new project is configured.
- Supabase management access was verified through the authenticated CLI. Creating the new hosted project is blocked by the account's two-active-free-project limit. Deployment awaits project capacity, hosted verification, and the configured public settings.

Follow `INSTALL-CLEAN.md` for deployment. Do not merge this draft into the live site with empty settings.
