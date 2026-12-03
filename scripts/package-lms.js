// Builds the LMS submission package (US-11.6):
//   release/retailflow-lms.zip    source code at the current commit, plus
//                                 data/retailflow.db       a freshly seeded SQLite database
//                                 data/retailflow-seed.sql the same database as SQL text
// Usage: npm run package:lms   (needs Git; commit your changes first)
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'release');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'retailflow-lms-'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

try {
  const dirty = git('status', '--porcelain', '--untracked-files=no');
  if (dirty) {
    console.warn('Warning: uncommitted changes are NOT included. The package uses the last commit.\n');
  }

  // 1. Seed a brand-new database in a separate process, using the app's own seed code.
  const seeded = path.join(work, 'seeded.db');
  execFileSync(process.execPath, ['-e', "require('./server/db').init()"], {
    cwd: root,
    env: { ...process.env, RETAILFLOW_DB_PATH: seeded },
    stdio: 'inherit',
  });

  // 2. Compact it into one self-contained file and write an SQL copy.
  const Database = require(path.join(root, 'node_modules', 'better-sqlite3'));
  const dbFile = path.join(work, 'retailflow.db');
  const src = new Database(seeded);
  src.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`);
  src.close();

  const db = new Database(dbFile, { readonly: true });
  const quote = (v) => (v === null ? 'NULL'
    : typeof v === 'number' || typeof v === 'bigint' ? String(v)
    : `'${String(v).replace(/'/g, "''")}'`);
  const lines = ['-- RetailFlow seed database', 'BEGIN TRANSACTION;'];
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  let rows = 0;
  for (const t of tables) {
    lines.push('', `${t.sql};`);
    for (const r of db.prepare(`SELECT * FROM "${t.name}"`).all()) {
      const cols = Object.keys(r);
      lines.push(`INSERT INTO "${t.name}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map((c) => quote(r[c])).join(', ')});`);
      rows++;
    }
  }
  lines.push('', 'COMMIT;', '');
  db.close();
  const sqlFile = path.join(work, 'retailflow-seed.sql');
  fs.writeFileSync(sqlFile, lines.join('\n'));

  // 3. Zip the committed source and add the database files under data/.
  fs.mkdirSync(outDir, { recursive: true });
  const zip = path.join(outDir, 'retailflow-lms.zip');
  git('archive', '--format=zip', '-o', zip,
    '--prefix=retailflow/data/', `--add-file=${dbFile}`, `--add-file=${sqlFile}`,
    '--prefix=retailflow/', 'HEAD');

  const commit = git('rev-parse', '--short', 'HEAD');
  console.log(`Created ${path.relative(root, zip)} (commit ${commit}, ${tables.length} tables, ${rows} rows, ${(fs.statSync(zip).size / 1048576).toFixed(1)} MB)`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
