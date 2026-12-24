# Retail service workspace

This is a server-side source workspace for a compatible host, not a website. See [installation.json](./installation.json) for the selected modules and packages. Use Node 24 and the pnpm version in [package.json](./package.json).

1. Run `pnpm install --no-frozen-lockfile` once to narrow the source workspace lockfile, then `pnpm typecheck`.
2. Set `DATABASE_URL` in the server environment to **a fresh PostgreSQL database**. Run `pnpm db:init` once. This is an atomic bootstrap of the public schema, not an upgrade or reset.
3. Run `pnpm start` to check the service imports. This exits; it does not create a web listener or any users. In your own server entry point, import [services.mjs](./services.mjs) first using `node --conditions=react-server --import tsx your-entry.mjs`. Do not override the preset or module environment.

The entry exports `db` and the selected `inventory` and/or `pos` services. The shop connects stock to checkout and returns automatically. The host must provide authenticated organization membership, permission checks, and application routes. Do not expose service functions or database credentials to clients. Shared schema types include other modules, but their tables are not installed.
