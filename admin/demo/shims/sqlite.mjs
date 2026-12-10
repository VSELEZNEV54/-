// node:sqlite для браузера: тот же DatabaseSync поверх SQLite в WebAssembly (sql.js).
// sql.js подключает sw.js; сохраненная база приходит из IndexedDB через globalThis.__tmDemo.
const clean = params => params.map(value => value === undefined ? null : typeof value === "boolean" ? Number(value) : value);

export class DatabaseSync {
  constructor() {
    const { SQL, dbBytes } = globalThis.__tmDemo;
    this.db = dbBytes ? new SQL.Database(dbBytes) : new SQL.Database();
  }

  exec(sql) {
    this.db.exec(sql);
  }

  prepare(sql) {
    const db = this.db;
    const withStatement = (params, fn) => {
      const statement = db.prepare(sql);
      try {
        if (params.length) statement.bind(clean(params));
        return fn(statement);
      } finally {
        statement.free();
      }
    };
    return {
      get: (...params) => withStatement(params, st => st.step() ? st.getAsObject() : undefined),
      all: (...params) => withStatement(params, st => {
        const rows = [];
        while (st.step()) rows.push(st.getAsObject());
        return rows;
      }),
      run: (...params) => {
        withStatement(params, st => st.step());
        return { changes: db.getRowsModified(), lastInsertRowid: db.exec("SELECT last_insert_rowid()")[0].values[0][0] };
      }
    };
  }

  // Снимок базы для IndexedDB. sql.js при выгрузке переоткрывает базу и сбрасывает PRAGMA, поэтому включаем их снова.
  exportBytes() {
    const bytes = this.db.export();
    this.db.exec("PRAGMA foreign_keys = ON;");
    return bytes;
  }
}

export default { DatabaseSync };
