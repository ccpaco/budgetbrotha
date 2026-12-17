// Pure helpers for categories and the groups that organize them, kept free of Dexie so they can be unit-tested
// with `npm test`. Groups only organize: transactions and bills always point at a category, never at a group.
import type { Bucket, Category, CategoryGroup, TxType } from "./db.js";

export const BUCKET_LABELS: Record<Bucket, string> = { need: "Need", want: "Want", investment: "Investment" };

// Shown for a category whose group is missing, so it never vanishes from a list.
export const UNGROUPED = "Ungrouped";

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

export function categoryIndex(categories: Category[]): Map<string, Category> {
  return new Map(categories.map((c) => [c.id, c]));
}

export function groupIndex(groups: CategoryGroup[]): Map<string, CategoryGroup> {
  return new Map(groups.map((g) => [g.id, g]));
}

// Groups of one kind, sorted by name.
export function groupsOf(groups: CategoryGroup[], kind: TxType): CategoryGroup[] {
  return groups.filter((g) => g.kind === kind).sort(byName);
}

// A group's categories, sorted by name.
export function categoriesIn(categories: Category[], groupId: string): Category[] {
  return categories.filter((c) => c.groupId === groupId).sort(byName);
}

// Categories of one kind whose group is gone or of the other kind.
export function ungroupedCategories(categories: Category[], groups: Map<string, CategoryGroup>, kind: TxType): Category[] {
  return categories.filter((c) => c.kind === kind && groups.get(c.groupId)?.kind !== kind).sort(byName);
}

// "Food › Groceries", or just the name when the group is missing; undefined when the id is unknown.
export function categoryPath(categories: Map<string, Category>, groups: Map<string, CategoryGroup>, id: string | undefined): string | undefined {
  const category = id ? categories.get(id) : undefined;
  if (!category) return undefined;
  const group = groups.get(category.groupId);
  return group ? `${group.name} › ${category.name}` : category.name;
}

// Every category of a kind, sectioned by group for a <select> with <optgroup>s. Empty groups are left out.
export function groupedOptions(categories: Category[], groups: CategoryGroup[], kind: TxType): { label: string; options: { id: string; label: string }[] }[] {
  const toOption = (c: Category) => ({ id: c.id, label: c.name });
  const sections = groupsOf(groups, kind)
    .map((g) => ({ label: g.name, options: categoriesIn(categories, g.id).filter((c) => c.kind === kind).map(toOption) }))
    .filter((s) => s.options.length > 0);
  const stray = ungroupedCategories(categories, groupIndex(groups), kind);
  if (stray.length) sections.push({ label: UNGROUPED, options: stray.map(toOption) });
  return sections;
}

// A category as stored before groups existed: a category could be the parent of others.
export interface LegacyCategory {
  id: string;
  name: string;
  kind: TxType;
  parentId?: string;
  bucket?: Bucket;
}

// Converts the old parent/subcategory tree into groups. Each parent with subcategories becomes a group of the
// same name holding them; the parent stays on as a category in that group only if something (a transaction or a
// bill, listed in `used`) points at it. Every other category goes into a "General" group of its kind. Ids of
// categories never change, so transactions and bills keep pointing at the same category.
export function groupLegacyCategories(
  legacy: LegacyCategory[],
  used: Set<string>,
  newId: () => string,
): { groups: CategoryGroup[]; categories: Category[] } {
  const byId = new Map(legacy.map((c) => [c.id, c]));
  const parentOf = (c: LegacyCategory) => {
    const parent = c.parentId !== undefined && c.parentId !== c.id ? byId.get(c.parentId) : undefined;
    // Only a top-level category of the same kind counts as a parent; anything else is treated as top-level.
    return parent && parent.parentId === undefined && parent.kind === c.kind ? parent : undefined;
  };

  const groups: CategoryGroup[] = [];
  const categories: Category[] = [];
  const groupFor = new Map<string, string>(); // parent id -> its new group id
  const general = new Map<TxType, string>();
  const generalGroup = (kind: TxType) => {
    let id = general.get(kind) ?? groups.find((g) => g.kind === kind && g.name === "General")?.id;
    if (!id) {
      id = newId();
      groups.push({ id, name: "General", kind });
    }
    general.set(kind, id);
    return id;
  };
  const add = (c: LegacyCategory, groupId: string) =>
    categories.push({ id: c.id, name: c.name, kind: c.kind, groupId, ...(c.kind === "expense" && c.bucket ? { bucket: c.bucket } : {}) });

  // Parents first, so their groups exist before anything else is placed.
  for (const c of legacy) {
    const parent = parentOf(c);
    if (!parent || groupFor.has(parent.id)) continue;
    const id = newId();
    groupFor.set(parent.id, id);
    groups.push({ id, name: parent.name, kind: parent.kind });
  }
  for (const c of legacy) {
    const parent = parentOf(c);
    if (parent) add(c, groupFor.get(parent.id)!);
    else if (groupFor.has(c.id)) {
      if (used.has(c.id)) add(c, groupFor.get(c.id)!);
    } else add(c, generalGroup(c.kind));
  }
  return { groups, categories };
}
