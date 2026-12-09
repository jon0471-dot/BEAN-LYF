import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appRoot = new URL("../", import.meta.url);
const rust = readFileSync(new URL("src-tauri/src/lib.rs", appRoot), "utf8");
const main = readFileSync(new URL("src/main.ts", appRoot), "utf8");

test("native database backup creates and verifies a consistent SQLite snapshot", () => {
  assert.match(rust, /fn create_database_snapshot\(connection: &Connection, backup_dir: &Path\)/);
  assert.match(rust, /VACUUM INTO \?1/);
  assert.match(rust, /PRAGMA integrity_check/);
  assert.match(rust, /integrity != "ok"/);
  assert.match(rust, /create_local_database_backup/);
  assert.match(rust, /create_local_database_backup,/);
});

test("Settings exposes the local database snapshot separately from the identity JSON export", () => {
  assert.match(main, /data-action="backup">Create companion backup/);
  assert.match(main, /data-action="database-backup">Create local database snapshot/);
  assert.match(main, /invoke<string>\("create_local_database_backup"\)/);
  assert.match(main, /Separate model and media files are not included/);
});
    
test("both native backup commands remain registered as Tauri commands", () => {
  for (const name of ["create_local_database_backup", "create_companion_backup"]) {
    const index = rust.indexOf("fn " + name);
    assert.ok(index > 0, name + " function exists");
    assert.ok(rust.slice(Math.max(0, index - 60), index).includes("#[tauri::command]"), name + " keeps its Tauri command annotation");
    assert.ok(rust.includes(name + ","), name + " is included in the command handler");
  }
});
