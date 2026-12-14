"use client";

import { useId } from "react";
import { Icon } from "./icons";
import "./styles/radio-check.css";

/** Checkbox múltiple con el radiocheck circular compartido. Toda la fila es táctil. */
export function RadioCheck({ label, description, checked, disabled, onChange }: {
 label: string;
 description?: string;
 checked: boolean;
 disabled?: boolean;
 onChange: (checked: boolean) => void;
}) {
 const descriptionId = useId();
 return <label className="radio-check">
  <span className="radio-check-control">
   <input type="checkbox" aria-label={label} aria-describedby={description ? descriptionId : undefined}
    checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
   <span className="radio-check-mark" aria-hidden="true"><Icon name="check" size={14} /></span>
  </span>
  <span className="radio-check-copy"><strong>{label}</strong>{description && <small id={descriptionId}>{description}</small>}</span>
 </label>;
}
