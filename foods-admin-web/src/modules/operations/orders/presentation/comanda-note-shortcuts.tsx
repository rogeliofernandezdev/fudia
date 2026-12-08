"use client";
import {useState} from "react";
import {Icon,Input} from "@/design-system";
import {
 defaultScopeForDestination,
 hasNoteShortcut,
 shortcutsForDestination,
 suggestNewShortcut,
 toggleNoteShortcut,
 type NoteShortcut,
 type NoteShortcutScope,
} from "@/modules/menu";

export function ComandaNoteShortcuts({
 note,
 destination,
 shortcuts,
 canCreate,
 disabled,
 onChange,
 onCreate,
}: {
 note: string;
 destination?: string;
 shortcuts: readonly NoteShortcut[];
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
 const suggested = canCreate ? suggestNewShortcut(note, shortcuts) : null;

 if (!visible.length && !canCreate) return null;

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

    {canCreate && !adding && suggested && (
     <button
      type="button"
      className="cmd-note-chip cmd-note-chip-save"
      disabled={disabled || saving}
      onClick={() => void saveShortcut(suggested, inferredScope)}
     >
      <Icon name="plus" size={14} />
      <span>Guardar «{suggested}»</span>
     </button>
    )}

    {canCreate && !adding && (
     <button
      type="button"
      className="cmd-note-chip cmd-note-chip-add"
      aria-label="Nuevo atajo de nota"
      disabled={disabled || saving}
      onClick={() => {
       setAdding(true);
       setNewLabel(suggested ?? "");
       setError("");
      }}
     >
      <Icon name="plus" size={14} />
      <span>{visible.length === 0 ? "Crear atajo" : "Atajo"}</span>
     </button>
    )}
   </div>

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
