# Run FindIt locally

## Prerequisites

- Install Node.js 24 LTS with npm. Node.js 22.13 or later in the 22.x line is also supported.
- Install MongoDB Community Server. The scripts find `mongod` on `PATH` or in the standard Windows installation directory. If needed, set `MONGOD_PATH` to the complete path to the executable.
- Use an installed Edge or Chrome browser for the automated browser checks. Edge is the default. To use Chrome, set `FINDIT_BROWSER` to `chrome`.

Open a terminal in the FindIt folder and install the packages once.

```text
npm ci
```

The launchers report missing prerequisites and leave package and system installation to you.
In PowerShell, use `npm.cmd` in place of `npm` if PowerShell blocks `npm.ps1`.

## Windows launchers

| File | What it does |
| --- | --- |
| `START-FINDIT.bat` | Starts normal development and opens the public browse page in your default browser. |
| `START-DEMO.bat` | Starts the isolated fictional demo, initializes it on first use, and opens the browser. |
| `STOP-FINDIT.bat` | Stops this checkout’s launcher-managed services. |

Double-click the file from File Explorer or run it from the FindIt folder. The first launch copies missing `server/.env` and `client/.env` from their examples. Existing settings are preserved. It waits for a writable MongoDB replica set, creates the required indexes, and checks the React page and its proxied Express readiness route before opening the browser. The default address is `http://127.0.0.1:5173`.

Running the same Start file again opens the running application. To change modes, run Stop first and then the other Start file. Stop leaves a compatible MongoDB process running when you started it manually. Browser tabs remain open. Set `FINDIT_NO_BROWSER=1` for a launcher run that should print the URL without opening a browser.

In normal mode, use **Sign in → Create an account** to register. To grant administrator access locally, register the account first and run this command with the local database running. Substitute the registered address for the example, then reload the app.

```text
npm run admin:provision -- student@example.test
```

### Demo accounts

Open `.local/demo/credentials.json` in a local editor after the first demo startup. It contains generated sign-ins for one moderator and three students. These credentials stay in the ignored runtime directory. The demo uses a separate `findit_demo` database and separate photos. Repeated startup preserves the first seed and its sign-ins.

## Portable startup with npm

Copy `server/.env.example` to `server/.env` if it is missing. The example uses the default local replica set. In the first terminal, run:

```text
npm run db:local
```

Wait for the writable-primary message. In the second terminal, run:

```text
npm run dev
```

Open [FindIt](http://127.0.0.1:5173) manually. To use the demo with portable startup, initialize it once while MongoDB runs.

```text
npm run demo:seed
```

Set the `FINDIT_DEMO` environment variable to `1` in the second terminal before running `npm run dev`. Clear the variable or open a fresh terminal to return to normal development. An existing demo is ready to start after its first seed. Use Ctrl+C in the app terminal, then in the database terminal, to stop services started this way.

## Checks

Run these commands from the FindIt folder. The Node and browser regression suites start disposable MongoDB instances. Start the isolated demo before running the final screenshot and accessibility command.

```text
npm test
npm run lint
npm run build
npm run test:browser
npm run test:browser:claims
npm run test:browser:admin
node server/scripts/verify-submission.js
```

The last command runs axe-core on rendered demo screens and writes the result screenshots to `docs/screenshots/`.

## Storage and troubleshooting

| Location | Contents |
| --- | --- |
| `.local/mongodb` | Default local replica-set files. The normal and demo databases are stored separately inside that replica set. |
| `server/uploads/` | Images uploaded in normal mode. |
| `.local/demo/uploads/` | Demo images. |
| `.local/demo/credentials.json` | Generated demo sign-ins. |
| `.local/launcher.log` | Recent launcher start and readiness diagnostics. |

- **Node.js, npm, or project dependencies missing** — install Node.js with npm, reopen the terminal, and run `npm ci` before launching again.
- **MongoDB executable missing** — install MongoDB Community Server or set `MONGOD_PATH`. For a startup failure, check `.local/launcher.log` and the replica-set `mongod.log`.
- **A port is already in use** — use a free port, or stop the service that owns it. The launcher only reuses a writable replica set whose name and storage directory match this checkout. The default MongoDB, API and frontend ports are `27018`, `4000` and `5173`. If changing MongoDB’s port, update `MONGODB_URI` and use the matching `MONGO_LOCAL_PORT` for a manual database start. If changing the API or frontend port, update `PORT` or `APP_ORIGIN` in `server/.env`. Portable startup also needs `API_PROXY_TARGET` in `client/.env` for a custom API port.
- **The browser opens to a connection or sign-in error** — use the exact origin printed by the launcher and verify there is a writable MongoDB primary. Demo sign-ins apply only in demo mode.
