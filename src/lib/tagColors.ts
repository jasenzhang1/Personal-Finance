/**
 * Section colors for tags, from Google Sheets' dropdown-chip palette so they feel like
 * the spreadsheet: a light fill with dark text, flipped in dark mode.
 */
export const TAG_COLORS = {
  red: { name: "Red", light: "#ffcfc9", dark: "#b10202" },
  orange: { name: "Orange", light: "#ffc8aa", dark: "#753800" },
  yellow: { name: "Yellow", light: "#ffe5a0", dark: "#473821" },
  green: { name: "Green", light: "#d4edbc", dark: "#11734b" },
  teal: { name: "Teal", light: "#c6dbe1", dark: "#215a6c" },
  blue: { name: "Blue", light: "#bfe1f6", dark: "#0a53a8" },
  purple: { name: "Purple", light: "#e6cff2", dark: "#5a3286" },
  pink: { name: "Pink", light: "#f9d0e4", dark: "#7a1f4b" },
  brown: { name: "Brown", light: "#e8d9c8", dark: "#5c3d1e" },
  gray: { name: "Gray", light: "#e8eaed", dark: "#3d3d3d" },
} as const;

export type TagColor = keyof typeof TAG_COLORS;
export const TAG_COLOR_KEYS = Object.keys(TAG_COLORS) as TagColor[];
export const isTagColor = (c: unknown): c is TagColor => typeof c === "string" && c in TAG_COLORS;

/** Until you pick one, a section gets a color from its name, so it stays the same everywhere. */
export function sectionColor(group: string | null | undefined, kind: string | null | undefined, chosen?: string | null): TagColor {
  if (isTagColor(chosen)) return chosen;
  if (kind === "income") return "green";
  if (kind === "investing") return "teal";
  if (kind !== "expense" || !group || /^(other|misc)$/i.test(group)) return "gray";
  const cycle: TagColor[] = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown"];
  let h = 0;
  for (const ch of group.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return cycle[h % cycle.length];
}

/** Inline style for a chip; the `tag-chip` class in globals.css picks the light or dark pair. */
export function chipStyle(color: TagColor): React.CSSProperties {
  const c = TAG_COLORS[color];
  return { ["--chip-light" as string]: c.light, ["--chip-dark" as string]: c.dark } as React.CSSProperties;
}
