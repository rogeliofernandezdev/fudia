import type {ReactNode,Ref,ChangeEventHandler,FocusEventHandler} from "react";
import {Icon,type IconName} from "./icons";
import {IconTile,type IconTileTone} from "./icon-tile";

/**
 * Bloque de formulario con título e icono tintado y una retícula de dos
 * columnas (una en móvil). Agrupa los campos por tema, como «Datos del gasto»
 * o «Medio de pago». `span-2` en un campo ocupa todo el ancho.
 */
export function FormSection({icon,title,tone="primary",appearance="soft",className="",bare=false,aside,children}:{icon:IconName;title:string;tone?:IconTileTone;/** Dato breve alineado a la derecha del título, p. ej. el `Status` del registro (2026-12-05, Detalle del pago). */aside?:ReactNode;/** `vivid` (2026-11-25, Caja y formularios con tabla): icono sólido, título de 16 px y línea fina debajo. */appearance?:"soft"|"vivid";className?:string;/** Conserva la retícula propia del formulario (no envuelve los campos). */bare?:boolean;children:ReactNode}){
  return <section className={["form-section",appearance==="vivid"?"is-vivid":"",className].filter(Boolean).join(" ")}>
    <h3 className="form-section-title"><IconTile name={icon} tone={tone} appearance={appearance} size="sm"/>{title}{aside&&<span className="form-section-aside">{aside}</span>}</h3>
    {bare?children:<div className="form-section-grid">{children}</div>}
  </section>;
}

export type ChoiceOption={value:string;label:string;icon?:IconName};

function ChoiceMark() {
  return <i className="choice-radio" aria-hidden="true"><Icon name="check" size={14}/></i>;
}

export function CheckGroup({ options, label, values, onChange, disabled }: {
  options: ChoiceOption[];
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  disabled?: boolean;
}) {
  return <div className="choice-group is-radio is-check" role="group" aria-label={label}>
    {options.map((option) => <label className="choice-option" key={option.value}>
      <ChoiceMark />
      <input type="checkbox" checked={values.includes(option.value)} disabled={disabled}
        onChange={(event) => onChange(event.target.checked
          ? [...values, option.value] : values.filter((value) => value !== option.value))} />
      <span>{option.label}</span>
    </label>)}
  </div>;
}

/**
 * Selección única de pocas opciones (hasta 5) como botones: se ven todas a la
 * vez y se eligen con un toque. Es un grupo de radios nativo, compatible con
 * `register` de React Hook Form (`<ChoiceGroup {...register("campo")}/>`).
 * `appearance="radio"` (2026-12-05): cada opción es un cuadro con check
 * circular (naranja con check blanco al elegirla) y todas reparten el ancho disponible.
 */
export function ChoiceGroup({options,label,name,value,defaultValue,onChange,onBlur,ref,disabled,initialFocus=false,appearance="button"}:{options:ChoiceOption[];label:string;name:string;value?:string;defaultValue?:string;onChange?:ChangeEventHandler<HTMLInputElement>;onBlur?:FocusEventHandler<HTMLInputElement>;ref?:Ref<HTMLInputElement>;disabled?:boolean;/** Primer foco del modal en la primera opción. */initialFocus?:boolean;appearance?:"button"|"radio"}){
  return <div className={appearance==="radio"?"choice-group is-radio":"choice-group"} role="radiogroup" aria-label={label}>
    {options.map((option,index)=><label className="choice-option" key={option.value}>
      {appearance==="radio"&&<ChoiceMark/>}
      <input type="radio" name={name} value={option.value} ref={ref} onChange={onChange} onBlur={onBlur} disabled={disabled} data-dialog-initial-focus={initialFocus&&index===0||undefined} {...(value!==undefined?{checked:value===option.value}:{defaultChecked:defaultValue===option.value})}/>
      {option.icon&&<Icon name={option.icon} size={16}/>}
      <span>{option.label}</span>
    </label>)}
  </div>;
}
