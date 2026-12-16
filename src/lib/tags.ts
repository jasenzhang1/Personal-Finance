/**
 * Tags (stored as categories): create, edit and delete them freely.
 * Expense tags and revenue tags are separate lists, like separate dropdowns in a spreadsheet.
 */
import type { Database } from "./sqlite";
import { FALLBACK_CATEGORY, PROTECTED_CATEGORIES, type CategoryKind } from "./categories";
import { categoryId } from "./db";

export type TagKind = "expense" | "income";

export interface TagInput {
  name: string;
  kind: TagKind;
  group?: string;
  icon?: string;
}

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function nameTaken(db: Database, name: string, exceptId?: number) {
  return !!db.prepare("SELECT 1 FROM categories WHERE lower(name) = lower(?) AND id != ?").get(name, exceptId ?? -1);
}

export function createTag(db: Database, t: TagInput): number {
  const name = clean(t.name);
  if (!name) throw new Error("Give the tag a name");
  if (t.kind !== "expense" && t.kind !== "income") throw new Error("A tag is either an expense or a revenue tag");
  if (nameTaken(db, name)) throw new Error(`There's already a tag called "${name}"`);
  // A new tag stands on its own unless you put it in a group (e.g. Food + Groceries under "Food").
  const group = clean(t.group) || (t.kind === "income" ? "Income" : name);
  const sort = (db.prepare("SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM categories").get() as { s: number }).s;
  const row = db
    .prepare("INSERT INTO categories (name, group_name, icon, kind, sort) VALUES (?, ?, ?, ?, ?) RETURNING id")
    .get(name, group, clean(t.icon) || (t.kind === "income" ? "💰" : "🏷️"), t.kind, sort) as { id: number };
  return row.id;
}

export function updateTag(db: Database, id: number, patch: { name?: string; group?: string; icon?: string }) {
  const cur = db.prepare("SELECT name, group_name, icon FROM categories WHERE id = ?").get(id) as
    | { name: string; group_name: string; icon: string }
    | undefined;
  if (!cur) throw new Error("That tag no longer exists");
  const name = patch.name === undefined ? cur.name : clean(patch.name);
  if (!name) throw new Error("A tag needs a name");
  if (name !== cur.name) {
    if (PROTECTED_CATEGORIES.includes(cur.name)) throw new Error(`"${cur.name}" is used by the app and can't be renamed`);
    if (nameTaken(db, name, id)) throw new Error(`There's already a tag called "${name}"`);
  }
  const group = patch.group === undefined ? cur.group_name : clean(patch.group) || name;
  const icon = patch.icon === undefined ? cur.icon : clean(patch.icon) || cur.icon;
  db.transaction(() => {
    db.prepare("UPDATE categories SET name = ?, group_name = ?, icon = ? WHERE id = ?").run(name, group, icon, id);
    if (name !== cur.name) rememberAlias(db, cur.name, id);
  })();
}

function rememberAlias(db: Database, oldName: string, id: number) {
  db.prepare("INSERT INTO category_aliases (name, category_id) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET category_id = excluded.category_id").run(oldName, id);
}

/**
 * Folds one tag into another: its transactions, rules and old names move over, then it's deleted.
 * E.g. merge the starter "Restaurants" into your "Food".
 */
export function mergeTag(db: Database, fromId: number, intoId: number): { moved: number } {
  if (fromId === intoId) return { moved: 0 };
  const from = db.prepare("SELECT name FROM categories WHERE id = ?").get(fromId) as { name: string } | undefined;
  if (!from) throw new Error("That tag no longer exists");
  if (PROTECTED_CATEGORIES.includes(from.name)) throw new Error(`"${from.name}" is used by the app and can't be merged away`);
  let moved = 0;
  db.transaction(() => {
    moved = db.prepare("UPDATE transactions SET category_id = ? WHERE category_id = ?").run(intoId, fromId).changes;
    db.prepare("UPDATE rules SET category_id = ? WHERE category_id = ?").run(intoId, fromId);
    db.prepare("UPDATE category_aliases SET category_id = ? WHERE category_id = ?").run(intoId, fromId);
    db.prepare("DELETE FROM budgets WHERE category_id = ?").run(fromId);
    rememberAlias(db, from.name, intoId);
    db.prepare("DELETE FROM categories WHERE id = ?").run(fromId);
  })();
  return { moved };
}

/** Deletes a tag. Its transactions move to the fallback tag of the same kind; its rules and budget go too. */
export function deleteTag(db: Database, id: number): { moved: number; to: string } {
  const cur = db.prepare("SELECT name, kind FROM categories WHERE id = ?").get(id) as { name: string; kind: CategoryKind } | undefined;
  if (!cur) throw new Error("That tag no longer exists");
  if (PROTECTED_CATEGORIES.includes(cur.name)) throw new Error(`"${cur.name}" is used by the app and can't be deleted`);
  const to = FALLBACK_CATEGORY[cur.kind];
  const toId = categoryId(db, to);
  let moved = 0;
  db.transaction(() => {
    moved = db.prepare("UPDATE transactions SET category_id = ? WHERE category_id = ?").run(toId, id).changes;
    db.prepare("DELETE FROM categories WHERE id = ?").run(id);
  })();
  return { moved, to };
}
