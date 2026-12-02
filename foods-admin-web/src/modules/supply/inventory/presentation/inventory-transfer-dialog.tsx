"use client";
import {Dialog} from "@/design-system/dialog";
import {useState} from "react";
import {Controller,useFieldArray,useForm,useWatch} from "react-hook-form";
import {Button,FormField,Icon,IconButton,IconTile,Input,ModalBody,ModalFooter,ModalForm,ModalHeader,Select,Textarea} from "@/design-system";
import {useSession} from "@/providers/session-context";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {inventoryTransferResolver} from "../domain/inventory-transfer-schema";
import type {InventoryProductOption,InventoryTransferDraft,LocationOption} from "../domain/types";
import {InventoryItemLookup} from "./inventory-item-lookup";

const trimDecimal=(value:number)=>String(Math.round(value*1000000)/1000000);

export function InventoryTransferDialog({locations,currentLocationId,busy,close,save}:{locations:LocationOption[];currentLocationId:string;busy:boolean;close:()=>void;save:(draft:InventoryTransferDraft)=>void}){
  const{location}=useSession();
  // Items picked in the lookups, kept to show stock and unit per line.
  const[picked,setPicked]=useState<Record<string,InventoryProductOption>>({});
  const destinations=locations.filter(option=>option.id!==currentLocationId);
  const hasDestinations=destinations.length>0;
  const originName=location?.name??"Local activo";
  const{control,register,handleSubmit,setError,clearErrors,setValue,formState:{errors,isSubmitted}}=useForm<InventoryTransferDraft>({
    defaultValues:{idempotencyKey:crypto.randomUUID(),toLocationId:destinations.length===1?destinations[0].id:"",notes:"",items:[{inventoryItemId:"",quantity:""}]},
    resolver:inventoryTransferResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const{fields,append,remove}=useFieldArray({control,name:"items"});
  const lines=useWatch({control,name:"items"})??[];
  const toLocationId=useWatch({control,name:"toLocationId"})??"";
  const selectedDestination=destinations.find(option=>option.id===toLocationId);
  const selectedIds=lines.map(line=>line?.inventoryItemId).filter(Boolean);
  const hasErrors=Object.keys(errors).length>0;
  const amount=(value:string|number)=>formatRegionalNumber(Number(value||0),location?.country,{maximumFractionDigits:6});

  const lineSummaries=fields.map((field,index)=>{
    const line=lines[index];
    const item=line?.inventoryItemId?picked[line.inventoryItemId]:undefined;
    const rawQty=line?.quantity?.trim()??"";
    const qtyNum=Number(rawQty);
    const hasQty=rawQty!==""&&Number.isFinite(qtyNum)&&qtyNum>0;
    const availableNum=item?Number(item.quantity):0;
    const exceeds=Boolean(item&&hasQty&&qtyNum>availableNum+0.000001);
    const outOfStock=Boolean(item&&availableNum<=0);
    const takesAll=Boolean(item&&hasQty&&!exceeds&&Math.abs(qtyNum-availableNum)<=0.000001);
    return {field,index,item,qtyNum,hasQty,availableNum,exceeds,outOfStock,takesAll};
  });

  const pickedCount=lineSummaries.filter(entry=>Boolean(entry.item)).length;
  const readyCount=lineSummaries.filter(entry=>entry.item&&entry.hasQty&&!entry.exceeds).length;
  const anyExceeds=lineSummaries.some(entry=>entry.exceeds);
  const canAddLine=!busy&&hasDestinations&&!lines.some(line=>!line?.inventoryItemId);

  function add(){
    append({inventoryItemId:"",quantity:""});
  }

  function fillMax(index:number,available:number){
    setValue(`items.${index}.quantity`,trimDecimal(available),{shouldDirty:true,shouldValidate:true});
    clearErrors(`items.${index}.quantity`);
  }

  function submit(draft:InventoryTransferDraft){
    let blocked=false;
    draft.items.forEach((line,index)=>{
      const item=picked[line.inventoryItemId];
      if(item&&Number(line.quantity)>Number(item.quantity)+0.000001){
        setError(`items.${index}.quantity`,{type:"manual",message:"Supera el stock disponible."});
        blocked=true;
      }
    });
    if(!blocked)save(draft);
  }

  return <div className="modal-backdrop modal-overlay-in" role="presentation">
    <Dialog onResponseClose={close} className="crud-modal inventory-transfer-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="inventory-transfer-title" aria-busy={busy}>
      <ModalHeader title="Transferir a otro local" titleId="inventory-transfer-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
      <ModalForm onSubmit={handleSubmit(submit)} noValidate inert={busy}>
        <ModalBody className="inventory-transfer-body">
          <section className="inventory-transfer-hero" aria-label="Ruta del traslado">
            <div className="inventory-transfer-node is-origin">
              <span className="inventory-transfer-node-label">Origen</span>
              <div className="inventory-transfer-origin-row" title={originName}>
                <IconTile name="store" tone="primary" size="sm"/>
                <strong>{originName}</strong>
              </div>
            </div>

            <span className={`inventory-transfer-bridge${hasDestinations?"":" is-muted"}`} aria-hidden="true">
              <Icon name="chevron" size={16}/>
            </span>

            {hasDestinations
              ?<div className="inventory-transfer-node is-destination">
                <FormField label="Local destino" error={errors.toLocationId?.message}>
                  <Select autoFocus disabled={busy} {...register("toLocationId")}>
                    <option value="">Selecciona destino</option>
                    {destinations.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
                  </Select>
                </FormField>
              </div>
              :<div className="inventory-transfer-node is-empty-destination">
                <span className="inventory-transfer-node-label">Local destino</span>
                <div className="inventory-transfer-empty-slot">
                  <Icon name="mapPin" size={16}/>
                  <span>Sin otro local activo</span>
                </div>
              </div>
            }
          </section>

          {!hasDestinations
            ?<section className="inventory-transfer-empty-state" role="status">
              <IconTile name="store" tone="primary" size="lg"/>
              <div>
                <h3>Agrega otro local para transferir stock</h3>
                <p>Actualmente solo tienes activo «{originName}». Crea o activa una segunda sede en Configuración para mover artículos entre locales.</p>
              </div>
            </section>
            :<>
              <section className="inventory-transfer-lines" aria-labelledby="inventory-transfer-lines-title">
                <div className="inventory-transfer-lines-head">
                  <div>
                    <h3 id="inventory-transfer-lines-title">Artículos a transferir</h3>
                    <p className="inventory-transfer-subtitle">Elige los artículos de origen y define la cantidad a enviar.</p>
                  </div>
                  <span className="inventory-transfer-count">
                    {pickedCount>0?`${pickedCount} ${pickedCount===1?"artículo":"artículos"}`:`${fields.length} ${fields.length===1?"línea":"líneas"}`}
                  </span>
                </div>

                {fields.length>0&&<div className="inventory-transfer-box">
                  <div className="inventory-transfer-box-head" aria-hidden="true">
                    <span>Artículo</span>
                    <span className="inventory-transfer-head-available">Disponible</span>
                    <span>Cantidad</span>
                    <span/>
                  </div>
                  <ol className="inventory-transfer-list">
                    {lineSummaries.map(({field,index,item,qtyNum,hasQty,availableNum,exceeds,outOfStock,takesAll})=>{
                      const lineErrors=errors.items?.[index];
                      const quantityMessage=lineErrors?.quantity?.message??(exceeds?"Supera el stock disponible.":undefined);
                      const rowInvalid=Boolean(lineErrors?.inventoryItemId||quantityMessage);
                      const canRemove=fields.length>1;
                      const showMax=Boolean(item&&availableNum>0&&!takesAll);
                      return <li key={field.id} className={`inventory-transfer-row${rowInvalid?" has-error":""}`}>
                        <div className="inventory-transfer-cell-item">
                          <Controller
                            control={control}
                            name={`items.${index}.inventoryItemId`}
                            render={({field:lookup})=><InventoryItemLookup
                              ariaLabel="Artículo"
                              value={item??null}
                              clearable={!busy}
                              invalid={Boolean(lineErrors?.inventoryItemId)}
                              disabled={busy}
                              excludeIds={selectedIds.filter(id=>id!==lookup.value)}
                              onChange={option=>{
                                if(option)setPicked(current=>({...current,[option.id]:option}));
                                else setValue(`items.${index}.quantity`,"",{shouldValidate:false});
                                lookup.onChange(option?.id??"");
                              }}
                            />}
                          />
                          {lineErrors?.inventoryItemId?.message&&<small className="field-error">{lineErrors.inventoryItemId.message}</small>}
                        </div>

                        <div className="inventory-transfer-cell-available">
                          <span className="inventory-transfer-mobile-label">Disponible</span>
                          {!item?<span className="inventory-transfer-dash">—</span>
                            :outOfStock?<span className="inventory-transfer-stock is-empty">Sin stock</span>
                            :<span className="inventory-transfer-stock is-ok">{amount(item.quantity)} <small>{item.unit}</small></span>
                          }
                        </div>

                        <div className="inventory-transfer-cell-qty">
                          <span className="inventory-transfer-mobile-label">Cantidad</span>
                          <div className="inventory-transfer-qty-row">
                            <span className="ds-input-shell inventory-transfer-quantity">
                              <Input
                                type="number"
                                min="0.001"
                                step="0.001"
                                inputMode="decimal"
                                placeholder="0"
                                disabled={busy}
                                aria-label={"Cantidad"+(item?" en "+item.unit:"")}
                                aria-invalid={Boolean(quantityMessage)}
                                {...register(`items.${index}.quantity`)}
                              />
                              {item&&<span className="inventory-transfer-unit">{item.unit}</span>}
                            </span>
                            {showMax&&<button type="button" className="inventory-transfer-max" disabled={busy} onClick={()=>fillMax(index,availableNum)}>Máx</button>}
                          </div>
                          {quantityMessage?<small className="field-error" role={exceeds?"alert":undefined}>{quantityMessage}</small>
                            :item&&takesAll?<small className="inventory-transfer-remaining is-all">Envía todo el stock</small>
                            :item&&hasQty&&!outOfStock?<small className="inventory-transfer-remaining">Quedarán {amount(Math.max(0,availableNum-qtyNum))} {item.unit}</small>
                            :null
                          }
                        </div>

                        <div className="inventory-transfer-cell-action">
                          <IconButton
                            icon="trash"
                            label="Quitar artículo"
                            className={canRemove?"danger":"inventory-transfer-remove-idle"}
                            onClick={()=>remove(index)}
                            disabled={busy||!canRemove}
                          />
                        </div>
                      </li>;
                    })}
                  </ol>
                </div>}

                {!fields.length&&<p className="inventory-transfer-empty">Agrega el primer artículo que quieres mover.</p>}

                <button type="button" className="inventory-transfer-add" onClick={add} disabled={!canAddLine}>
                  <Icon name="plus" size={16}/>
                  <span>Agregar artículo</span>
                </button>

                {errors.items?.message&&<small className="field-error" role="alert">{errors.items.message}</small>}
              </section>

              {/* Un solo campo: sin título de sección que repita su etiqueta. */}
              <FormField label="Nota" optional error={errors.notes?.message}>
                <Textarea className="inventory-transfer-notes" rows={2} maxLength={500} disabled={busy} placeholder="Motivo o referencia del traslado" {...register("notes")}/>
              </FormField>

              {isSubmitted&&hasErrors&&<div className="inventory-validation" role="alert"><Icon name="alert" size={16}/><span>Revisa los campos marcados antes de guardar.</span></div>}
            </>
          }
        </ModalBody>

        {hasDestinations&&<div className={`inventory-transfer-summary${anyExceeds?" is-danger":""}`} role={anyExceeds?"alert":"status"}>
          <div className="inventory-transfer-summary-meta">
            <b>{anyExceeds?"Revisa las cantidades ingresadas":selectedDestination?`${originName} → ${selectedDestination.name}`:`Desde ${originName}`}</b>
            <span>{anyExceeds?"Al menos un artículo supera el stock disponible en origen.":readyCount>0?"El stock se descontará de origen y sumará en destino al guardar.":"Selecciona un artículo y su cantidad para preparar el traslado."}</span>
          </div>
          <div className={`inventory-transfer-summary-card${anyExceeds?" is-danger":readyCount>0?" is-ready":""}`}>
            <span>{anyExceeds?"Con excedente":"Listos"}</span>
            <strong>{anyExceeds?lineSummaries.filter(entry=>entry.exceeds).length:readyCount}</strong>
          </div>
        </div>}

        <ModalFooter>
          <Button type="button" action="cancel" onClick={close} disabled={busy}>Cancelar</Button>
          <Button type="submit" disabled={busy||!hasDestinations} loading={busy}>{busy?"Guardando…":"Guardar"}</Button>
        </ModalFooter>
      </ModalForm>
    </Dialog>
  </div>;
}
