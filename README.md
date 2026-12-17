# MedLife Pharmacy — Turso / SQLite version

This version supports the shared online Turso database. If Turso credentials are
not present, the application uses the local SQLite file `data/medlife.db`.

## Connect to your existing Turso database

1. Keep the `.env` file in the project root (the same folder as `server.js`).
2. Put the credentials in `.env`:

   ```env
   TURSO_DATABASE_URL=libsql://YOUR-DATABASE-NAME-YOUR-ORG.aws-eu-central-1.turso.io
   TURSO_AUTH_TOKEN=YOUR_NEW_AUTH_TOKEN
   ```

3. Do not share the token or upload `.env` to GitHub. `.gitignore` excludes it.
4. Run `npm start` (Node.js 22.13 or newer).
5. Open `http://localhost:3000`.

The application creates any missing tables in Turso and keeps the newer CRM,
online orders, customer profiles, dashboard, forecast and sales-history features.
If the Turso database already contains accounts, existing online data is kept;
the local database is not copied over it. The CSV sales history is imported once,
using the `meta.history_v1` marker.

Online mode sends SQL requests to Turso's HTTPS pipeline using the system `curl`
command. Current Windows 10/11, macOS and Linux systems normally include curl.
No npm packages are required.

## Local mode

If `.env` has no `TURSO_DATABASE_URL`, the app uses `data/medlife.db`.

## Important

- Use a newly generated Turso auth token if an old token was ever shared.
- Never put `.env` or your auth token in GitHub.
- The included `data/medlife.db` is a starter database; your existing populated
  Turso database is not overwritten.
- To stop the server, press `Ctrl+C`.
