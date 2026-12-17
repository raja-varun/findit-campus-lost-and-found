# FindIt

FindIt is a campus lost and found portal for a MERN technical assessment. The current release includes account registration, sign-in, sign-out and session-aware account access. The item, claims and moderation flows are defined in the API contract for future work.

## Run locally

Use Node.js 24 LTS with npm 10 or newer. The project also supports Node.js 22.13 or later in the 22.x line. Install MongoDB Community Server for the local database and integration tests. The launcher uses `mongod` from a standard Windows installation or `PATH`. Set `MONGOD_PATH` to the full executable path for a custom installation. See the [MongoDB Community Server installation guide](https://www.mongodb.com/docs/manual/administration/install-community/).

From the project root, install dependencies and start the database in the first PowerShell terminal.

```powershell
npm.cmd ci
npm.cmd run db:local
```

Wait for MongoDB to report a writable primary. The launcher creates or reopens the single-member `findit-local` replica set at `127.0.0.1:27018`. It keeps data in the ignored `.local/mongodb` directory. The launcher binds to loopback and uses MongoDB without database credentials for local development. If the port is occupied, set `MONGO_LOCAL_PORT` to a free port in the database terminal and update the API's `MONGODB_URI` to match. A custom port uses its own `.local/mongodb-<port>` directory. Keep the database terminal open and stop MongoDB with Ctrl+C when finished. [MongoDB replica-set setup](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/)

In a second terminal, create the local API environment file and start both apps.

```powershell
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
npm.cmd run dev
```

Open the [FindIt client](http://127.0.0.1:5173) at the exact address in `APP_ORIGIN`. Create an account, then sign in. Vite forwards `/api` to Express. [API readiness](http://127.0.0.1:4000/api/v1/ready) returns `200` when MongoDB responds and `503` without a database connection. When a database URI is configured, the API checks connectivity and creates the required authentication indexes before listening. Keep credentials in ignored environment files or process environment variables.

| Variable | Purpose |
| --- | --- |
| `HOST`, `PORT` | Express bind address and port. Defaults to `127.0.0.1:4000`. |
| `APP_ORIGIN` | Exact browser origin, without a slash or path. Defaults to `http://127.0.0.1:5173`. Use HTTPS in production. |
| `MONGODB_URI` | MongoDB connection URI. The example points to the localhost replica set. With an empty value, only the API shell runs and authentication returns `503`. |
| `MONGOD_PATH` | Optional path to `mongod.exe` for the launcher and integration tests. Set in the shell before running them. |
| `MONGO_LOCAL_PORT` | Optional database launcher port, default `27018`. Update the API URI if you change it. |
| `API_PROXY_TARGET` | Optional `client/.env` override for Vite. Match the API address if you change `PORT`. |

## Root commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the Vite and Express development processes together. |
| `npm run dev:client` | Run Vite on `127.0.0.1:5173`. |
| `npm run dev:server` | Run Express in Node watch mode on `127.0.0.1:4000`. |
| `npm run db:local` | Start the persistent local single-member MongoDB replica set. |
| `npm start` | Run Express without watch mode. |
| `npm run lint` | Check JavaScript, JSX and configuration. |
| `npm test` | Run HTTP, model and auth regressions. The suite launches and removes its own MongoDB replica set on a free port. |
| `npm run build` | Compile the client to `client/dist/`. |

The build produces static client assets. Serve them on the same HTTPS origin as `/api` in a hosted environment. See [authentication controls and limits](docs/ARCHITECTURE.md#identity-and-data).

## Project documents

- [Delivery phases and acceptance criteria](docs/PROJECT_PLAN.md)
- [Architecture, storage and matching rules](docs/ARCHITECTURE.md)
- [REST API and authorization contract](docs/API_CONTRACT.md)
- [Test plan](docs/TEST_PLAN.md)
- [Code0 activity plan and first prompt](CODE0_USAGE.md)
