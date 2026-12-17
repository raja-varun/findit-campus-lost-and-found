# FindIt

FindIt is a campus lost and found portal for a MERN technical assessment. WP-01 provides an HTTP health shell, a responsive React starter, Mongoose models and the implementation contracts for later work packages.

## Run locally

Use Node.js 24 LTS with npm 10 or newer. The project also allows Node.js 22.13 or newer in the 22.x line. MongoDB is optional for the WP-01 starter. A replica set or suitable managed MongoDB deployment is required for later transactional claim decisions. See the [Vite runtime requirements](https://vite.dev/guide/), [Mongoose server compatibility table](https://mongoosejs.com/docs/compatibility.html) and [MongoDB transaction availability](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).

Run these commands from the project root.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [the Vite frontend](http://127.0.0.1:5173) or [API liveness](http://127.0.0.1:4000/api/v1/health). Vite forwards browser requests under `/api` to Express. [API readiness](http://127.0.0.1:4000/api/v1/ready) returns `503` until real MongoDB connectivity is configured. Use `npm` in shells where the standard npm executable is available directly.

For database-backed readiness, copy `server/.env.example` to `server/.env` and set `MONGODB_URI` to your running MongoDB instance. Restart the API. A configured database that fails to connect prevents API startup. Copy `client/.env.example` to `client/.env` if you need to change the development proxy target. Restart Vite after changing it. Keep credentials in ignored environment files or process environment variables.

## Root commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the Vite and Express development processes together. |
| `npm run dev:client` | Run Vite on `127.0.0.1:5173`. |
| `npm run dev:server` | Run Express in Node watch mode on `127.0.0.1:4000`. |
| `npm start` | Run Express without watch mode. |
| `npm run lint` | Check JavaScript, JSX and configuration. |
| `npm test` | Run the HTTP and model tests without a MongoDB server. |
| `npm run build` | Compile the client to `client/dist/`. |

The build produces static client assets. Serve them on the same origin as `/api` when setting up a hosted environment. Local Git is initialized on `main`.

## Project documents

- [Delivery phases and acceptance criteria](docs/PROJECT_PLAN.md)
- [Architecture, storage and matching rules](docs/ARCHITECTURE.md)
- [REST API and authorization contract](docs/API_CONTRACT.md)
- [Test plan](docs/TEST_PLAN.md)
- [Code0 activity plan and first prompt](CODE0_USAGE.md)
