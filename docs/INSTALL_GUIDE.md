# RetailFlow — Installation Guide

This guide covers running RetailFlow on your own computer, deploying the demo environment on Render, and building the package submitted to the LMS.

## 1. Requirements

| Item | Version |
|---|---|
| Node.js | 22 or higher (tested with 24 and 26) |
| npm | 9 or higher (included with Node.js) |
| Git | Any recent version; needed only to clone the repository or build the LMS package |
| Operating system | Windows, macOS or Linux |
| Browser | A current version of Chrome, Edge, Firefox or Safari |

No database server is needed. RetailFlow stores its data in a SQLite file, `data/retailflow.db`.

Check your versions:

```bash
node --version
npm --version
```

## 2. Get the source code

Choose one:

- **From GitHub**

  ```bash
  git clone https://github.com/shlpthn/retailflow.git
  cd retailflow
  ```

- **From the LMS package:** unzip `retailflow-lms.zip` and open a terminal in the `retailflow` folder it contains.

## 3. Install dependencies

Run these from the project folder:

```bash
npm install
npm --prefix client install
```

**If `npm install` fails while building `better-sqlite3`** (for example with "Could not find any Python installation"), use this instead. The package already includes a ready-built database driver for Windows, macOS and Linux:

```bash
npm install --ignore-scripts
```

## 4. Start the application

```bash
npm start
```

This builds the web client and starts the server. When the terminal shows `RetailFlow running at http://localhost:3000`, open <http://localhost:3000>.

To stop the server, press `Ctrl+C` in the terminal.

### Development mode (optional)

Use two terminals to get automatic reloading while editing code:

```bash
# Terminal 1: server on http://localhost:3000
npm run dev

# Terminal 2: web client on http://localhost:5173
npm run dev:client
```

Then open <http://localhost:5173>.

## 5. Settings

Set these as environment variables before starting the server. All are optional on your own computer.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `RETAILFLOW_DB_PATH` | `data/retailflow.db` | Location of the SQLite database file |
| `RETAILFLOW_JWT_SECRET` | A built-in development value | Secret used to sign sign-in tokens. **Set a long random value on any shared or public server** |

Generate a strong secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## 6. Database

- **First start:** if `data/retailflow.db` does not exist, the server creates it with sample data: 2 stores, 5 products, stock for both stores, one 10% promotion (`SAVE10`) and 7 demo accounts.
- **Sample accounts:** listed in the *Default Demo Accounts* section of `README.md`, and in the User Guide.
- **Reset to sample data:** stop the server, delete `data/retailflow.db` and any `retailflow.db-wal` and `retailflow.db-shm` files next to it, then start again.
- **Back up:** stop the server, then copy `data/retailflow.db` (and the `-wal` and `-shm` files if present).
- **Inspect the data:** open `data/retailflow.db` with any SQLite tool, such as DB Browser for SQLite. Most tables store each record as JSON in a `json` column.

The LMS package also includes `data/retailflow-seed.sql`, the sample database as SQL statements. To rebuild a database from it with the SQLite command-line tool:

```bash
sqlite3 data/retailflow.db < data/retailflow-seed.sql
```

## 7. Check the installation

Run the automated checks (the server must not be running on port 3000):

```bash
node test/api.smoke.js
node test/db.flush.smoke.js
node qc/run.js
```

The first two print `RESULT: ... passed, 0 failed`. The QC suite takes about a minute and writes `qc/results/latest.json`.

## 8. Demo environment on Render

The repository includes `render.yaml`, a Render Blueprint for a free demo instance.

1. Sign in at <https://dashboard.render.com> with a GitHub account that can access the repository (or a fork of it).
2. Choose **New → Blueprint**, select the repository and apply it.
3. Render installs the dependencies, builds the client, creates a random `RETAILFLOW_JWT_SECRET` and starts the server.
4. Open the `onrender.com` address shown on the service page and sign in with a demo account.

**Limits of the free instance**

- It sleeps after 15 minutes without visitors and takes about a minute to wake. Open the site a few minutes before a presentation.
- It has no permanent disk: after it sleeps, restarts or redeploys, the database returns to the sample data.
- The demo passwords are public in this repository. Enter fake data only.

## 9. Build the LMS package

1. Commit your changes; the package is built from the last commit.
2. Install dependencies (section 3).
3. Run:

   ```bash
   npm run package:lms
   ```

4. Upload `release/retailflow-lms.zip`.

The zip contains the source code (without `node_modules` or build output) and a `data` folder with:

| File | Content |
|---|---|
| `retailflow.db` | Freshly seeded SQLite database, used automatically when the app starts |
| `retailflow-seed.sql` | The same data as SQL statements |

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `EADDRINUSE` / port 3000 in use | Stop the other program, or start with another port, for example `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`) |
| `better-sqlite3` fails to install | Use `npm install --ignore-scripts` (section 3) |
| Blank page at <http://localhost:3000> | Make sure the client was built: run `npm run build:client`, then `npm start` |
| "Invalid credentials" for a demo account | The database may contain changed passwords; reset it (section 6) |
| Data disappeared on Render | Expected on the free instance (section 8) |
