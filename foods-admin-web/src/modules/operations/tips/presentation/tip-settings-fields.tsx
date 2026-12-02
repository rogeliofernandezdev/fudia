"use client";
import {useId} from "react";
import {ChoiceGroup,FormField,MoneyInput,type ChoiceOption} from "@/design-system";
import type {TipSettings} from "../domain/types";
import "./tips.css";

const modeOptions:ChoiceOption[]=[
  {value:"disabled",label:"Desactivadas"},
  {value:"suggest",label:"Solo sugerir"},
  {value:"collect",label:"Cobrar y registrar"},
];

export function TipSettingsFields({value,onChange,disabled=false,currency,channelOptions}:{value:TipSettings;onChange:(value:TipSettings)=>void;disabled?:boolean;currency:string;channelOptions:{value:string;label:string}[]}){
  const modeName=useId();
  return <div className="tip-settings-form">
    <FormField as="div" className="tip-mode-field" label="Funcionamiento">
      <ChoiceGroup name={modeName} label="Funcionamiento de propinas" options={modeOptions} value={value.mode} disabled={disabled} onChange={event=>{const mode=event.target.value as TipSettings["mode"];onChange({...value,mode,showSuggestion:mode==="suggest"?true:value.showSuggestion})}}/>
    </FormField>
    {value.mode!=="disabled"&&<>
      <FormField className="tip-percent-field" label="Porcentaje sugerido">
        <MoneyInput symbol="%" position="after" required disabled={disabled} value={String(value.percentage)} onChange={event=>{const raw=event.target.value.replace(",",".");const next=raw===""?0:Number(raw);if(!Number.isNaN(next)&&next>=0&&next<=100)onChange({...value,percentage:next})}}/>
      </FormField>
      {value.mode==="collect"&&<div className="tip-toggles">
        <label className="tip-toggle">
          <input type="checkbox" checked={value.showSuggestion} disabled={disabled} onChange={event=>onChange({...value,showSuggestion:event.target.checked})}/>
          <span className="tip-toggle-copy"><b>Sugerir en la precuenta</b><small>Muestra el porcentaje antes de cobrar</small></span>
          <span className="tip-toggle-track" aria-hidden="true"/>
        </label>
        <label className="tip-toggle">
          <input type="checkbox" checked={value.allowFixed} disabled={disabled} onChange={event=>onChange({...value,allowFixed:event.target.checked})}/>
          <span className="tip-toggle-copy"><b>Permitir monto libre</b><small>El cliente puede elegir otra cifra</small></span>
          <span className="tip-toggle-track" aria-hidden="true"/>
        </label>
      </div>}
      <fieldset className="tip-channels">
        <legend>Tipos de atención</legend>
        <div className="tip-channel-list">
          {channelOptions.map(channel=><label className="tip-channel-option" key={channel.value}>
            <input type="checkbox" checked={value.channels.includes(channel.value)} disabled={disabled} onChange={event=>onChange({...value,channels:event.target.checked?[...value.channels,channel.value]:value.channels.filter(item=>item!==channel.value)})}/>
            <span>{channel.label}</span>
          </label>)}
        </div>
      </fieldset>
    </>}
    <p className="tip-help">{value.mode==="disabled"?"No se sugerirán ni registrarán nuevas propinas en este local.":value.mode==="suggest"?"La sugerencia es voluntaria. No se registra ni se cobra automáticamente.":`El cliente debe aceptar la propina. Se registra separada del consumo, en ${currency}.`}</p>
  </div>;
}
