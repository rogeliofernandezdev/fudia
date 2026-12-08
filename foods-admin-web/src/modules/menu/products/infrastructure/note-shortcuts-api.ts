import {apiFetch} from "@/shared/api/client";
import type {NoteShortcut, NoteShortcutListResponse, NoteShortcutScope} from "../domain/note-shortcuts";

export function listNoteShortcuts({activeOnly = false}: {activeOnly?: boolean} = {}) {
  const path = activeOnly ? "note-shortcuts?activeOnly=true" : "note-shortcuts";
  return apiFetch<NoteShortcutListResponse>(path);
}

export function createNoteShortcut(input: {
  label: string;
  scope: NoteShortcutScope;
  sortOrder?: number;
}) {
  return apiFetch<NoteShortcut>("note-shortcuts", {
    method: "POST",
    body: JSON.stringify({
      label: input.label.trim(),
      scope: input.scope,
      sortOrder: input.sortOrder ?? 0,
    }),
  });
}

export function updateNoteShortcut(
  id: string,
  input: {
    label: string;
    scope: NoteShortcutScope;
    sortOrder?: number;
    active?: boolean;
  },
) {
  return apiFetch<NoteShortcut>(`note-shortcuts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({
      label: input.label.trim(),
      scope: input.scope,
      sortOrder: input.sortOrder ?? 0,
      ...(input.active !== undefined ? {active: input.active} : {}),
    }),
  });
}

export function deleteNoteShortcut(id: string) {
  return apiFetch<void>(`note-shortcuts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
