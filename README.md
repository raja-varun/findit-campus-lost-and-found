# FindIt

FindIt is a campus lost and found portal for a MERN technical assessment. Anyone can browse and filter public reports. Signed-in users can report lost or found items, add one photo, and manage their submissions under **My reports**. Open reports show potential matches to their reporters. Found reports accept private ownership claims, which the reporter reviews before marking the item recovered. Full moderation is planned for WP-05.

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

Open the [FindIt client](http://127.0.0.1:5173) at the exact address in `APP_ORIGIN`. Sign in to report an item. Vite forwards `/api` to Express. [API readiness](http://127.0.0.1:4000/api/v1/ready) returns `200` when MongoDB responds and `503` without a database connection. When a database URI is configured, the API checks connectivity and builds the authentication and report indexes before listening. Keep credentials in ignored environment files or process environment variables.

| Variable | Purpose |
| --- | --- |
| `HOST`, `PORT` | Express bind address and port. Defaults to `127.0.0.1:4000`. |
| `APP_ORIGIN` | Exact browser origin, without a slash or path. Defaults to `http://127.0.0.1:5173`. Use HTTPS in production. |
| `MONGODB_URI` | MongoDB connection URI. The example uses the local replica set. With an empty value, liveness works and database-backed routes return `503`. |
| `MONGOD_PATH` | Optional path to `mongod.exe` for the launcher and integration tests. Set in the shell before running them. |
| `MONGO_LOCAL_PORT` | Optional database launcher port, default `27018`. Update the API URI if you change it. |
| `API_PROXY_TARGET` | Optional `client/.env` override for Vite. Match the API address if you change `PORT`. |
| `FINDIT_BROWSER` | Optional installed Chromium channel for `npm run test:browser`. Defaults to `msedge`. Use `chrome` for Google Chrome. |

## Root commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the Vite and Express development processes together. |
| `npm run dev:client` | Run Vite on `127.0.0.1:5173`. |
| `npm run dev:server` | Run Express in Node watch mode on `127.0.0.1:4000`. |
| `npm run db:local` | Start the persistent local single-member MongoDB replica set. |
| `npm start` | Run Express without watch mode. |
| `npm run lint` | Check JavaScript, JSX and configuration. |
| `npm test` | Run the HTTP, model, authentication, report, match and claim tests against disposable MongoDB replica sets. |
| `npm run test:browser` | Exercise the React application in an installed Chromium browser through Vite, Express, and an isolated MongoDB replica set. Screenshots go to `.local/screenshots`. |
| `npm run test:browser:claims` | Exercise matching, private claims, acceptance and recovery with three browser accounts. |
| `npm run build` | Compile the client to `client/dist/`. |
| `npm run uploads:cleanup` | With the API stopped and MongoDB running, remove unreferenced image files at least one hour old. |

The build produces static client assets. Serve them on the same HTTPS origin as `/api` in a hosted environment. See [authentication controls and limits](docs/ARCHITECTURE.md#identity-and-data).

Each report can have one JPEG, PNG or WebP image up to 5 MiB. The server decodes and re-encodes the image as WebP, then stores it in ignored `server/uploads/`. Back up that directory and the database together. The filesystem design is intended for one API server. A withdrawn report remains in **My reports** and its image is removed. Public discovery defaults to open reports. [Image storage and discovery details](docs/ARCHITECTURE.md#reports-and-discovery)

Open an eligible report under **My reports** to see matches. Use **Claims** to track your submissions or switch to **Received claims**. Only the claimant and the found report's reporter can read the evidence and review note. After a handoff, the reporter can mark the found item recovered. Claim writes require a replica set or a supported sharded deployment. The included local launcher starts a replica set. [Matching and claim behavior](docs/API_CONTRACT.md#matching)

## Project documents

- [Delivery phases and acceptance criteria](docs/PROJECT_PLAN.md)
- [Architecture, storage and matching rules](docs/ARCHITECTURE.md)
- [REST API and authorization contract](docs/API_CONTRACT.md)
- [Test plan](docs/TEST_PLAN.md)
- [Code0 activity plan and first prompt](CODE0_USAGE.md)
