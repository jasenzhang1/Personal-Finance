import { DatabaseSync, type StatementSync, type SQLInputValue } from "node:sqlite";

/**
 * A small wrapper over Node's built-in SQLite (node:sqlite) exposing the subset of the
 * better-sqlite3 API this app uses: prepare().run/get/all, exec, pragma and transaction().
 * Using the built-in module means no native add-on to compile on install.
 */

type Params = SQLInputValue[] | [Record<string, SQLInputValue>];

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

// node:sqlite returns rows with a null prototype; copy them into plain objects so they
// serialize cleanly (e.g. when passed from Server to Client Components).
const plain = (row: unknown) => (row == null ? undefined : { ...(row as object) });

export class Statement {
  constructor(private readonly stmt: StatementSync) {}

  run(...params: Params): RunResult {
    const r = (this.stmt.run as (...p: Params) => { changes: number | bigint; lastInsertRowid: number | bigint })(...params);
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get(...params: Params): unknown {
    return plain((this.stmt.get as (...p: Params) => unknown)(...params));
  }

  all(...params: Params): unknown[] {
    return (this.stmt.all as (...p: Params) => unknown[])(...params).map(plain);
  }
}

export class Database {
  private readonly db: DatabaseSync;
  private depth = 0;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
  }

  prepare(sql: string): Statement {
    return new Statement(this.db.prepare(sql));
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  pragma(sql: string): void {
    this.db.exec(`PRAGMA ${sql}`);
  }

  close(): void {
    this.db.close();
  }

  /** Like better-sqlite3: returns a function that runs `fn` atomically. Nested calls use savepoints. */
  transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => {
      const sp = `sp${this.depth}`;
      this.db.exec(this.depth === 0 ? "BEGIN" : `SAVEPOINT ${sp}`);
      this.depth++;
      try {
        const result = fn(...args);
        this.depth--;
        this.db.exec(this.depth === 0 ? "COMMIT" : `RELEASE ${sp}`);
        return result;
      } catch (e) {
        this.depth--;
        if (this.depth === 0) this.db.exec("ROLLBACK");
        else this.db.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw e;
      }
    };
  }
}
