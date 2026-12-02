"use client";

import {useMemo,useId,type Ref} from "react";
import dynamic from "next/dynamic";
import type {DropdownIndicatorProps,SelectInstance,StylesConfig} from "react-select";
import {timezoneOptions,type TimezoneOption} from "@/shared/format/timezones";
import {Icon} from "./icons";
import {Skeleton} from "./skeleton";

function TimezoneChevron(props:DropdownIndicatorProps<TimezoneOption,false>){
  return <span {...props.innerProps} style={{display:"grid",placeItems:"center",padding:"0 var(--space-2-5)",color:props.isDisabled?"var(--ink-300)":"var(--ink-500)",transform:"rotate(90deg)"}}><Icon name="chevron" size={16}/></span>;
}

// react-select se descarga cuando un formulario muestra el selector (alta de local u
// onboarding), no con Organización o Plataforma; mientras tanto ocupa el alto del control.
const SearchSelect=dynamic(()=>import("react-select"),{ssr:false,loading:()=><Skeleton height="var(--control-height)"/>}) as unknown as typeof import("react-select").default;

const styles:StylesConfig<TimezoneOption,false>={
  control:(base,state)=>({...base,minHeight:"var(--control-height)",height:"var(--control-height)",borderRadius:"var(--radius-control)",borderColor:state.selectProps["aria-invalid"]?"var(--danger)":state.isFocused?"var(--primary-600)":"var(--line)",boxShadow:state.isFocused?(state.selectProps["aria-invalid"]?"var(--ring-danger)":"var(--ring-focus)"):"none",backgroundColor:state.isDisabled?"var(--cloud-100)":"var(--surface)",fontSize:"var(--font-size-control)",transition:"var(--transition-surface)","&:hover":{borderColor:state.selectProps["aria-invalid"]?"var(--danger)":state.isFocused?"var(--primary-600)":"var(--line-strong)"}}),
  valueContainer:base=>({...base,padding:"0 var(--space-3)"}),
  input:base=>({...base,margin:0,padding:0,color:"var(--ink-950)",fontSize:"var(--font-size-control)"}),
  singleValue:base=>({...base,color:"var(--ink-950)",fontSize:"var(--font-size-control)",fontWeight:"var(--control-value-weight,var(--weight-semibold))"}),
  placeholder:base=>({...base,color:"var(--ink-400)",fontSize:"var(--font-size-control)",fontWeight:"var(--weight-regular)"}),
  indicatorSeparator:base=>({...base,display:"none"}),
  menu:base=>({...base,backgroundColor:"var(--surface)",borderRadius:"var(--radius-control)",border:"var(--stroke-1) solid var(--line)",boxShadow:"var(--elevation-3)",overflow:"hidden"}),
  menuPortal:base=>({...base,zIndex:200}),
  option:(base,state)=>({...base,minHeight:"var(--control-height)",display:"flex",alignItems:"center",fontSize:"var(--font-size-control)",overflowWrap:"anywhere",backgroundColor:state.isSelected?"var(--primary-600)":state.isFocused?"var(--primary-100)":"var(--surface)",color:state.isSelected?"var(--surface)":"var(--ink-700)"}),
  noOptionsMessage:base=>({...base,fontSize:"var(--font-size-control)"}),
};

type Props={
  value:string;
  onChange:(value:string)=>void;
  onBlur?:()=>void;
  name?:string;
  disabled?:boolean;
  invalid?:boolean;
  inputRef?:Ref<SelectInstance<TimezoneOption,false>>;
};

export function TimezoneSelect({value,onChange,onBlur,name,disabled,invalid,inputRef}:Props){
  const id=useId();
  const options=useMemo(()=>timezoneOptions(value),[value]);
  return <SearchSelect<TimezoneOption,false>
    ref={inputRef} inputId={`${id}-timezone`} instanceId={id} name={name}
    aria-label="Zona horaria" aria-invalid={invalid}
    options={options} value={options.find(option=>option.value===value)??null}
    onChange={option=>onChange(option?.value??"")} onBlur={onBlur}
    isSearchable isClearable={false} isDisabled={disabled}
    placeholder="Buscar ciudad o zona..." noOptionsMessage={()=>"No hay coincidencias"}
    styles={styles} components={{DropdownIndicator:TimezoneChevron}} className="react-select-container" classNamePrefix="rs"
    menuPortalTarget={typeof document==="undefined"?undefined:document.body} menuPosition="fixed"
  />;
}
