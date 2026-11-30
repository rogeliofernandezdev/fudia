"use client";
import {useRef,useState} from "react";
import {createPortal} from "react-dom";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {useForm} from "react-hook-form";
import {Button,FormField,IconButton,Input,Select,Skeleton,ModalHeader,ModalFooter} from "@/design-system";
import {Dialog} from "@/design-system/dialog";
import {useSession} from "@/providers/session-context";
import {createInventoryUnit,listInventoryUnits} from "../infrastructure/inventory-units-api";
import {inventoryUnitResolver,type InventoryUnit,type InventoryUnitDraft} from "../domain/inventory-unit";

export function PurchaseUnitField({value,onChange,error,help,disabled,onBusyChange}:{value:string;onChange:(value:string)=>void;error?:string;help?:string;disabled:boolean;onBusyChange:(busy:boolean)=>void}){
 const{organization,can}=useSession();
 const qc=useQueryClient();
 const queryKey=["inventory-units",organization?.id];
 const query=useQuery({queryKey,queryFn:listInventoryUnits,staleTime:30000});
 const[creating,setCreating]=useState(false);
 const[selected,setSelected]=useState<InventoryUnit|null>(null);
 const[family,setFamily]=useState("");
 const units=query.data?.items??[];
 const options=selected&&!units.some(unit=>unit.code===selected.code)?[...units,selected]:units;
 const families=[...new Map(options.filter(unit=>unit.family).map(unit=>[unit.family,unit.familyLabel])).entries()];
 const activeFamily=family||options.find(unit=>unit.code===value)?.family||"";
 const visibleOptions=activeFamily?options.filter(unit=>unit.family===activeFamily):options;
 function close(){setCreating(false);onBusyChange(false)}
 return <>
  {!query.isLoading&&!query.isError&&families.length>0&&<FormField label="Se mide por"><Select aria-label="Se mide por" value={activeFamily} disabled={disabled||creating} onChange={event=>{
   setFamily(event.target.value);
   const suggested=options.find(unit=>unit.family===event.target.value&&unit.inventoryDefault);
   onChange(suggested?.code??"");
  }}><option value="">Selecciona cómo se mide</option>{families.map(([code,label])=><option key={code} value={code}>{label}</option>)}</Select></FormField>}
  <FormField label="Unidad de inventario" as="div" help={help} error={query.isError?query.error.message:error}>
   {query.isLoading?<div className="purchase-reference-loading" role="status" aria-label="Cargando unidades"><Skeleton width="70%"/></div>:<div className="purchase-reference-controls">
    <Select aria-label="Unidad de inventario" aria-description={query.isError?query.error.message:error||help} value={value} disabled={disabled||creating||query.isError||options.length===0} aria-invalid={Boolean(error)||query.isError} onChange={event=>{setFamily(options.find(unit=>unit.code===event.target.value)?.family??"");onChange(event.target.value)}}>
     <option value="">{query.isError?"No pudimos cargar las unidades":options.length?"Selecciona una unidad":"No hay unidades registradas"}</option>
     {visibleOptions.map(unit=><option key={unit.id} value={unit.code}>{unit.name}</option>)}
    </Select>
    {query.isError?<Button type="button" kind="secondary" icon="refresh" disabled={disabled||query.isFetching} onClick={()=>void query.refetch()}>Reintentar</Button>:can("purchases.manage")&&<IconButton icon="plus" label="Nueva unidad" disabled={disabled||creating} onClick={()=>{setCreating(true);onBusyChange(true)}}/>}
   </div>}
  </FormField>
  {creating&&createPortal(<InventoryUnitDialog close={close} save={unit=>{setSelected(unit);setFamily(unit.family??"");onChange(unit.code);qc.setQueryData<{items:InventoryUnit[]}>(queryKey,current=>({items:[...(current?.items??[]).filter(item=>item.code!==unit.code),unit]}));void qc.invalidateQueries({queryKey});close()}}/>,document.body)}
 </>;
}

/** Alta de unidad: solo el nombre. El código interno lo genera el backend y no se muestra. */
export function InventoryUnitDialog({close,save}:{close:()=>void;save:(unit:InventoryUnit)=>void}){
 const{register,handleSubmit,setError,formState:{errors}}=useForm<InventoryUnitDraft>({defaultValues:{name:""},resolver:inventoryUnitResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const saving=useRef(false);
 const mutation=useMutation({mutationFn:createInventoryUnit,retry:false,onSuccess:save,onError:error=>{
  if(error&&typeof error==="object"&&"code" in error&&error.code==="inventory_unit_name_taken")setError("name",{type:"server",message:"Ya existe una unidad con ese nombre."},{shouldFocus:true});
 },onSettled:()=>{saving.current=false}});
 const nameTaken=errors.name?.type==="server";
 function submit(){
  void handleSubmit(value=>{
   if(saving.current)return;
   saving.current=true;mutation.mutate(value);
  })();
 }
 // El modal vive en un portal dentro del formulario del insumo: el envío no debe
 // propagarse a él, y solo Guardar persiste (Enter no guarda).
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal supplier-modal modal-panel-in" aria-labelledby="inventory-unit-title" aria-busy={mutation.isPending}>
  <ModalHeader title="Nueva unidad" titleId="inventory-unit-title" onClose={close} busy={mutation.isPending} closeLabel="Cerrar"/>
  <form onSubmit={event=>{event.preventDefault();event.stopPropagation()}} noValidate><div className="form-grid">
   <FormField label="Nombre" className="span-2" error={errors.name?.message}><Input data-dialog-initial-focus maxLength={80} placeholder="Ej. Atado" disabled={mutation.isPending} {...register("name")}/></FormField>
   {mutation.isError&&!nameTaken&&<p className="field-error span-2" role="alert">{mutation.error?.message}</p>}
  </div>
  <ModalFooter><Button type="button" action="cancel" disabled={mutation.isPending} onClick={close}>Cancelar</Button><Button type="button" disabled={mutation.isPending} onClick={submit} loading={mutation.isPending}>{mutation.isPending?"Guardando…":"Guardar"}</Button></ModalFooter></form>
 </Dialog></div>;
}
