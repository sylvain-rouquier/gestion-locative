// D1 simulé par node:sqlite avec les vraies migrations du coffre (tests du coffre et de la signature).
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function fauxD1(dossier = "migrations-coffre", avant?: (db: DatabaseSync, migration: string) => void): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dossier).sort()) {
    avant?.(db, f);
    db.exec(readFileSync(`${dossier}/${f}`, "utf8"));
  }
  const stmt = (sql: string, vals: unknown[] = []) => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    first: async () => (db.prepare(sql).get(...(vals)) as unknown) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(vals)) }),
    run: async () => (/\breturning\b/i.test(sql) ? { results: db.prepare(sql).all(...(vals)) } : db.prepare(sql).run(...(vals))),
  });
  const batch = async (stmts: ReturnType<typeof stmt>[]) => {
    db.exec("BEGIN");
    try {
      const r = [];
      for (const s of stmts) r.push(await s.run());
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  return { prepare: (sql: string) => stmt(sql), batch, _db: db } as unknown as D1Database;
}

