"use client";
import {useState} from "react";
import {Icon,Input,Skeleton} from "@/design-system";
import {
 defaultScopeForDestination,
 hasNoteShortcut,
 normalizeShortcutText,
 shortcutsForDestination,
 splitNoteSegments,
 toggleNoteShortcut,
 type NoteShortcut,
 type NoteShortcutScope,
} from "@/modules/menu";

export function ComandaNoteShortcuts({
 note,
 destination,
 shortcuts,
 loading = false,
 loadError = false,
 onRetry,
 canCreate,
 disabled,
 onChange,
 onCreate,
}: {
 note: string;
 destination?: string;
 shortcuts: readonly NoteShortcut[];
 loading?: boolean;
 loadError?: boolean;
 onRetry?: () => void;
 canCreate: boolean;
 disabled: boolean;
 onChange: (nextNote: string) => void;
 onCreate: (input: {label: string; scope: NoteShortcutScope}) => Promise<NoteShortcut>;
}) {
 const [adding, setAdding] = useState(false);
 const [newLabel, setNewLabel] = useState("");
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState("");
 const inferredScope = defaultScopeForDestination(destination);

 const visible = shortcutsForDestination(shortcuts, destination);
 const visibleKeys = new Set(visible.map((item) => normalizeShortcutText(item.label)));
 // Conserva como chips removibles cualquier nota previa que no esté en los atajos activos (p. ej. pedidos del bot o editados).
 const extraSelected = splitNoteSegments(note).filter((segment) => !visibleKeys.has(normalizeShortcutText(segment)));

 async function saveShortcut(labelToSave: string, scopeToSave: NoteShortcutScope) {
  const clean = labelToSave.trim().replace(/\s+/g, " ");
  if (clean.length < 2 || clean.length > 40 || clean.includes(",")) {
   setError(clean.includes(",") ? "No uses comas en el atajo." : "Usa entre 2 y 40 caracteres.");
   return;
  }
  setSaving(true);
  setError("");
  try {
   const created = await onCreate({label: clean, scope: scopeToSave});
   if (!hasNoteShortcut(note, created.label)) {
    onChange(toggleNoteShortcut(note, created.label));
   }
   setAdding(false);
   setNewLabel("");
  } catch (err) {
   setError(err instanceof Error ? err.message : "No pudimos guardar el atajo.");
  } finally {
   setSaving(false);
  }
 }

 if (loading && !visible.length && !extraSelected.length) {
  return (
   <div className="cmd-note-shortcuts" aria-label="Cargando atajos de nota" aria-busy="true">
    <div className="cmd-note-chips">
     <Skeleton width="var(--size-72)" height="var(--size-32)" radius="var(--radius-pill)" />
     <Skeleton width="var(--size-96)" height="var(--size-32)" radius="var(--radius-pill)" />
     <Skeleton width="var(--size-80)" height="var(--size-32)" radius="var(--radius-pill)" />
    </div>
   </div>
  );
 }

 return (
  <div className="cmd-note-shortcuts" aria-label="Atajos rápidos de nota">
   <div className="cmd-note-chips">
    {visible.map((item) => {
     const active = hasNoteShortcut(note, item.label);
     return (
      <button
       key={item.id}
       type="button"
       className={`cmd-note-chip${active ? " is-active" : ""}`}
       aria-pressed={active}
       disabled={disabled || saving}
       onClick={() => onChange(toggleNoteShortcut(note, item.label))}
      >
       {active && <Icon name="check" size={14} />}
       <span>{item.label}</span>
      </button>
     );
    })}

    {extraSelected.map((segment) => (
     <button
      key={`custom:${normalizeShortcutText(segment)}`}
      type="button"
      className="cmd-note-chip is-active"
      aria-pressed={true}
      disabled={disabled || saving}
      onClick={() => onChange(toggleNoteShortcut(note, segment))}
     >
      <Icon name="check" size={14} />
      <span>{segment}</span>
     </button>
    ))}

    {canCreate && !adding && (
     <button
      type="button"
      className="cmd-note-chip cmd-note-chip-add"
      aria-label="Nuevo atajo de nota"
      disabled={disabled || saving}
      onClick={() => {
       setAdding(true);
       setNewLabel("");
       setError("");
      }}
     >
      <Icon name="plus" size={14} />
      <span>{visible.length === 0 ? "Crear atajo" : "Atajo"}</span>
     </button>
    )}
   </div>

   {loadError && (
    <p className="cmd-note-status is-error" role="alert">
     No pudimos cargar los atajos.
     {onRetry && (
      <button type="button" className="cmd-note-retry" onClick={onRetry}>
       Reintentar
      </button>
     )}
    </p>
   )}

   {!loadError && !visible.length && !extraSelected.length && !canCreate && (
    <p className="cmd-note-status">Sin atajos configurados.</p>
   )}

   {canCreate && adding && (
    <div className="cmd-note-creator">
     <Input
      autoFocus
      maxLength={40}
      enterKeyHint="done"
      value={newLabel}
      disabled={disabled || saving}
      aria-busy={saving}
      placeholder="Ej. Sin ají (Enter para guardar)"
      aria-label="Texto del nuevo atajo"
      aria-invalid={Boolean(error)}
      onChange={(event) => {
       setNewLabel(event.target.value);
       if (error) setError("");
      }}
      onBlur={() => {
       if (saving) return;
       setAdding(false);
       setError("");
      }}
      onKeyDown={(event) => {
       if (event.key === "Enter") {
        event.preventDefault();
        void saveShortcut(newLabel, inferredScope);
       } else if (event.key === "Escape") {
        event.preventDefault();
        setAdding(false);
        setError("");
       }
      }}
     />
     {error && <small className="field-error cmd-note-creator-error">{error}</small>}
    </div>
   )}
  </div>
 );
}
