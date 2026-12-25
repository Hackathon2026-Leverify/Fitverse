# FITVERSE backend

The API for the user app and both dashboards. The design is in [docs/architecture.md](../docs/architecture.md).

## Run it

You need Node 24 or later. Nothing else: with no `DATABASE_URL`, it uses a PostgreSQL that runs inside Node and keeps its files in `.fitverse/dev-db` in your user folder.

```
npm install
npm run migrate
npm run seed:reference
npm run seed:sample
npm run dev
```

It listens on http://127.0.0.1:4000, and http://127.0.0.1:4000/openapi.json lists every route. Stop the server before running the other commands, because the local database allows one program at a time.

To make somebody an admin, have them register first, then run:

```
npm run create-admin -- person@example.com
```

To pretend to pay for a Passport, copy `.env.example` to `.env`. It turns on the sandbox provider.

## Commands

| Command | Does |
|---|---|
| `npm test` | Every end-to-end test, on the local database |
| `npm run test:pg` | The same tests through the driver production uses |
| `npm run test:race` | Requests that arrive at the same moment. Needs a real PostgreSQL, and **erases** the database you name, which must end in `_test` |
| `npm run typecheck` | Checks types |
| `npm run seed:sample` | Adds invented gyms and prices. Refuses to run in production |
| `npm run jobs` | Ends old subscriptions and adds monthly gym earnings. Run it daily |

## Production

Set `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` and `PASS_SECRET`. The server will not start without them, or with sandbox payments on. Run `npm run migrate` and `npm run seed:reference` before the first start.
