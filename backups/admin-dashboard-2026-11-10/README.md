# Admin dashboard backup

Snapshot taken before replacing the dashboard overview with the Coming soon page on 10 November 2026. Includes the overview, dashboard, reports, styles, and dashboard service. The existing dashboard and reports source files remain in place.

To restore the previous entry point from the frontend repository root:

```sh
tar -xzf backups/admin-dashboard-2026-11-10/implementation.tar.gz src/pages/Admin/AdminOverview.tsx
```
