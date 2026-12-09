# app/

> L2 | Parent: [frontend/AGENTS.md](../AGENTS.md)

- `layout.tsx` mounts the shared providers and chatbot around all pages.
- `page.tsx` renders the public landing page.
- `not-found.tsx` renders the fallback for unknown pages.
- `globals.css` supplies styles shared across routes.
- `sitemap.ts` exposes the public sitemap.
- `(auth)/` contains sign-in, registration, email verification and password recovery.
- `(dashboard)/`, `(doctor)/`, `(provider)/` and `(admin)/` group pages under role-specific layouts.
- `privacy/` and `terms/` serve the public policies.
- [api/](api/AGENTS.md) contains HTTP handlers compiled by Next.js.

[PROTOCOL]: Update this header on change, then check AGENTS.md
