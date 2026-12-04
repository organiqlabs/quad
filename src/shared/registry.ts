/**
 * Deny-list registry reader and matcher.
 *
 * The registry is the single source of truth. `[PATTERNS]` lines are `glob|category`;
 * `[CATEGORIES]` lines are `key|Label`. The generator prefixes each glob with
 * `:(exclude,icase)` for git. The runtime matcher reproduces that semantics:
 * case-insensitive, `*` matches any run of characters including `/`, and the implicit
 * leading `*` makes every pattern match at any depth (root included).
 */

export type ExcludeEntry = { category: string; label: string; glob: string };
export type Sentinel = { path: string; token: string };

export type Registry = {
  entries: ExcludeEntry[];
  categories: Map<string, string>;
  sentinels: Sentinel[];
};

/** Parse the registry into ordered, deduplicated entries. */
export function parseRegistry(text: string): Registry {
  const categories = new Map<string, string>();
  const entries: ExcludeEntry[] = [];
  const sentinels: Sentinel[] = [];
  const seen = new Set<string>();
  let section = "";

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) continue;
    if (/^\[[A-Z]+\]$/.test(line)) {
      section = line.slice(1, -1);
      continue;
    }
    const parts = line.split("|");
    if (parts.length !== 2) continue;
    const [a, b] = parts as [string, string];
    if (section === "CATEGORIES") {
      categories.set(a.trim(), b.trim());
    } else if (section === "PATTERNS") {
      const glob = a.trim();
      const category = b.trim();
      if (!glob || seen.has(glob)) continue;
      seen.add(glob);
      entries.push({ category, label: categories.get(category) ?? "", glob });
    } else if (section === "SENTINELS") {
      sentinels.push({ path: a.trim(), token: b.trim() });
    }
  }
  return { entries, categories, sentinels };
}

/** Convert a registry glob into the git pathspec used by `git diff`. */
export function toGitPathspec(glob: string): string {
  return `:(exclude,icase)${glob}`;
}

/** Escape a glob into a case-insensitive RegExp anchored at both ends. */
function globToRegExp(glob: string): RegExp {
  const body = glob
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[\\s\\S]*");
  return new RegExp(`^${body}$`, "i");
}

/** Return true when a path matches any registry pattern. */
export function isExcluded(path: string, entries: ExcludeEntry[]): boolean {
  return entries.some((entry) => globToRegExp(entry.glob).test(path));
}
