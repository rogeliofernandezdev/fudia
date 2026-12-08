export type NoteShortcutScope = "all" | "kitchen" | "bar";

export interface NoteShortcut {
  id: string;
  label: string;
  scope: NoteShortcutScope;
  sortOrder: number;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface NoteShortcutScopeOption {
  value: NoteShortcutScope;
  label: string;
}

export interface NoteShortcutListResponse {
  items: NoteShortcut[];
  scopeOptions: NoteShortcutScopeOption[];
}

export interface NoteShortcutDraft {
  id?: string;
  label: string;
  scope: NoteShortcutScope;
  sortOrder: number;
  active: boolean;
}

export function normalizeShortcutText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function cleanShortcutLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function splitNoteSegments(note: string): string[] {
  return note
    .split(",")
    .map((part) => cleanShortcutLabel(part))
    .filter(Boolean);
}

export function hasNoteShortcut(note: string, label: string): boolean {
  const target = normalizeShortcutText(label);
  if (!target) return false;
  return splitNoteSegments(note).some((segment) => normalizeShortcutText(segment) === target);
}

export function toggleNoteShortcut(note: string, label: string): string {
  const cleanLabel = cleanShortcutLabel(label);
  const target = normalizeShortcutText(cleanLabel);
  if (!target) return note;
  const segments = splitNoteSegments(note);
  const existingIndex = segments.findIndex((segment) => normalizeShortcutText(segment) === target);
  if (existingIndex >= 0) {
    return segments.filter((_, index) => index !== existingIndex).join(", ");
  }
  return [...segments, cleanLabel].join(", ");
}

export function shortcutsForDestination(
  shortcuts: readonly NoteShortcut[],
  destination?: string,
): NoteShortcut[] {
  const active = shortcuts.filter((item) => item.active);
  if (!destination) return active;
  if (destination === "kitchen") {
    const kitchen = active.filter((item) => item.scope === "kitchen");
    const general = active.filter((item) => item.scope === "all");
    return [...kitchen, ...general];
  }
  if (destination === "bar" || destination === "direct") {
    const bar = active.filter((item) => item.scope === "bar");
    const general = active.filter((item) => item.scope === "all");
    return [...bar, ...general];
  }
  return active;
}

/**
 * Sugiere guardar como atajo el último segmento escrito por el usuario en la nota
 * cuando tiene entre 2 y 40 caracteres y todavía no existe en el catálogo.
 */
export function suggestNewShortcut(
  note: string,
  existing: readonly NoteShortcut[],
): string | null {
  const segments = splitNoteSegments(note);
  const candidate = segments[segments.length - 1];
  if (!candidate) return null;
  if (candidate.length < 2 || candidate.length > 40 || candidate.includes(",")) return null;
  const normalized = normalizeShortcutText(candidate);
  if (existing.some((item) => normalizeShortcutText(item.label) === normalized)) return null;
  return candidate;
}

export function defaultScopeForDestination(destination?: string): NoteShortcutScope {
  if (destination === "kitchen") return "kitchen";
  if (destination === "bar" || destination === "direct") return "bar";
  return "all";
}
