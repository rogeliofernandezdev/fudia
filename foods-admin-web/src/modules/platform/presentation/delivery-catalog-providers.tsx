"use client";

import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {
 Button,DataTable,EmptyState,ErrorState,FormField,InlineNotice,Input,Modal,ModalBody,ModalCancel,
 ModalFooter,ModalForm,RowActionButton,Select,Status,TableSkeleton,
} from "@/design-system";
import {DeliveryVerification} from "@/modules/delivery-catalog";
import {DeliveryVendorSandboxDialog} from "./delivery-vendor-sandbox-dialog";
import {useFeedback} from "@/providers";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import type {CatalogProviderDraft,CatalogProviderSettings} from "../domain/types";
import {listCatalogProviders,saveCatalogProvider,testCatalogProvider,testCatalogProviderDraft} from "../infrastructure/platform-api";

const queryKey = ["platform-delivery-catalog-providers"];
const columns = ["Proveedor","Estado","Acciones"];
const blank: CatalogProviderDraft = {
 code: "", name: "", origin: "", priceStepCents: 1, enabled: false, outboundToken: "", callbackToken: "",
};

export function DeliveryCatalogProviders() {
 const query = useQuery({queryKey,queryFn:listCatalogProviders});
 const client = useQueryClient();
 const {notify} = useFeedback();
 const [editing,setEditing] = useState<CatalogProviderSettings | "new" | null>(null);
 const [draft,setDraft] = useState(blank);
 const [sandbox,setSandbox] = useState(false);
 const [verifiedDraftKey,setVerifiedDraftKey] = useState<string | null>(null);
 const trimmedOrigin = draft.origin.trim();
 const trimmedOutbound = draft.outboundToken.trim();
 const currentDraftKey = `${trimmedOrigin}\n${trimmedOutbound}`;
 const save = useMutation({
  mutationFn: () => saveCatalogProvider(draft, editing !== "new"),
  onSuccess: (item) => {
   const shouldVerify = verifiedDraftKey === currentDraftKey;
   notify({tone:"success",title:"Proveedor guardado",message:item.name});
   setVerifiedDraftKey(null);
   setDraft(blank);
   setEditing(null);
   if (shouldVerify) {
    void testCatalogProvider(item.code)
     .catch(() => undefined)
     .finally(() => { void refreshQueriesAfterWrite(client,[queryKey,["delivery-integrations"]]); });
   } else {
    void refreshQueriesAfterWrite(client,[queryKey,["delivery-integrations"]]);
   }
  },
 });
 const test = useMutation({
  mutationFn: (input: {mode:"saved";code:string} | {mode:"draft";origin:string;outboundToken:string}) =>
   input.mode === "draft"
    ? testCatalogProviderDraft({origin:input.origin,outboundToken:input.outboundToken})
    : testCatalogProvider(input.code),
  onSuccess: (result, input) => {
   if (input.mode === "saved") {
    void refreshQueriesAfterWrite(client,[queryKey]);
   } else if (result.level === "declared") {
    setVerifiedDraftKey(`${input.origin}\n${input.outboundToken}`);
   } else {
    setVerifiedDraftKey(null);
   }
  },
 });
 function open(item:CatalogProviderSettings | "new") {
  save.reset();
  test.reset();
  setVerifiedDraftKey(null);
  setDraft(item === "new" ? blank : {...blank,...item});
  setEditing(item);
 }
 const items = query.data ?? [];
 const editingProvider = editing && editing !== "new" ? editing : null;
 const rotating = Boolean(trimmedOutbound || draft.callbackToken.trim());
 const originChanged = editing === "new" || (editingProvider !== null && trimmedOrigin !== editingProvider.origin);
 const credentialsRequired = editing === "new" || rotating || originChanged;
 const testingDraft = originChanged || trimmedOutbound.length > 0;
 const outboundValid = /^[!-~]{32,512}$/.test(trimmedOutbound);
 const canTest = !testingDraft || (Boolean(trimmedOrigin) && outboundValid);
 const testHint = !trimmedOrigin
  ? "Ingresa la dirección HTTPS de la API para probar la conexión."
  : !trimmedOutbound
   ? "Ingresa la credencial para enviar para probar la conexión antes de guardar."
   : "La credencial para enviar debe tener entre 32 y 512 caracteres, sin espacios.";
 return <>
  <section className="panel management" aria-label="Integraciones de catálogo">
   <div className="toolbar">
    <p>Proveedores que los restaurantes pueden conectar a su catálogo.</p>
    <Button kind="secondary" icon="link" onClick={()=>setSandbox(true)}>Probar sandbox</Button>
    <Button icon="plus" onClick={()=>open("new")}>Nuevo proveedor</Button>
   </div>
   {query.isPending ? <TableSkeleton columns={columns} label="Cargando proveedores"/>
    : query.isError ? <ErrorState title="No pudimos cargar los proveedores" text={query.error.message}
      retrying={query.isFetching} onRetry={()=>void query.refetch()}/>
    : !items.length ? <EmptyState icon="link" title="Aún no hay proveedores de catálogo"
      text="Agrega un proveedor para que los restaurantes puedan vincularlo."/>
    : <DataTable label="Proveedores de catálogo">
      <thead><tr>{columns.map((column)=><th key={column}>{column}</th>)}</tr></thead>
      <tbody>{items.map((item)=><tr key={item.code}>
       <td><strong>{item.name}</strong></td>
       <td><Status active={item.enabled}>{item.enabled ? "Activo" : "Inactivo"}</Status></td>
       <td><RowActionButton action="edit" label={"Editar " + item.name} onClick={()=>open(item)}/></td>
      </tr>)}</tbody>
    </DataTable>}
  </section>
  {sandbox && <DeliveryVendorSandboxDialog close={()=>setSandbox(false)}/>}
  {editing && <Modal title={editing === "new" ? "Nuevo proveedor de catálogo" : "Editar proveedor de catálogo"}
    onClose={()=>{setDraft(blank);setEditing(null);setVerifiedDraftKey(null)}} busy={save.isPending||test.isPending} size="md">
   <ModalForm onSubmit={(event)=>{event.preventDefault();if (!save.isPending && !test.isPending) save.mutate()}}>
    <ModalBody>
     <FormField label="Nombre"><Input autoFocus required minLength={2} maxLength={120} value={draft.name}
       onChange={(event)=>setDraft({...draft,name:event.target.value})}/></FormField>
     {editing === "new" && <FormField label="Identificador del proveedor"
       help="Se usa en la dirección donde el proveedor confirma las publicaciones.">
       <Input required pattern="[a-z](?:[a-z0-9]|-){1,39}" value={draft.code} placeholder="Ej. proveedor-delivery"
         onChange={(event)=>setDraft({...draft,code:event.target.value.toLowerCase()})}/>
     </FormField>}
     <FormField label="Dirección HTTPS de la API"><Input type="url" autoComplete="off" required value={draft.origin}
       onChange={(event)=>{test.reset();setVerifiedDraftKey(null);setDraft({...draft,origin:event.target.value})}}/></FormField>
     <FormField label="Incremento de precio en céntimos" help="Por ejemplo, 10 para precios con incrementos de S/ 0.10.">
       <Input type="number" min={1} max={100} required value={draft.priceStepCents}
         onChange={(event)=>setDraft({...draft,priceStepCents:Number(event.target.value)})}/>
     </FormField>
     <FormField label="Credencial para enviar" optional={!credentialsRequired}
       help="Mínimo 32 caracteres, sin espacios.">
       <Input type="password" required={credentialsRequired} autoComplete="new-password" minLength={32} maxLength={512}
         value={draft.outboundToken}
         onChange={(event)=>{test.reset();setVerifiedDraftKey(null);setDraft({...draft,outboundToken:event.target.value})}}/>
     </FormField>
     <FormField label="Credencial para recibir confirmaciones" optional={!credentialsRequired}
       help="Mínimo 32 caracteres, sin espacios.">
       <Input type="password" required={credentialsRequired} autoComplete="new-password" minLength={32} maxLength={512}
         value={draft.callbackToken} onChange={(event)=>setDraft({...draft,callbackToken:event.target.value})}/>
     </FormField>
     <FormField label="Estado">
       <Select value={draft.enabled ? "active" : "inactive"} onChange={(event)=>setDraft({...draft,enabled:event.target.value === "active"})}>
         <option value="inactive">Inactivo</option><option value="active">Activo</option>
       </Select>
     </FormField>
     {(!testingDraft && editingProvider)
       ? <DeliveryVerification result={test.data ?? editingProvider.verification}/>
       : test.data ? <DeliveryVerification result={test.data}/> : null}
     <Button type="button" icon="refresh" kind="secondary"
       onClick={()=>testingDraft
         ? test.mutate({mode:"draft",origin:trimmedOrigin,outboundToken:trimmedOutbound})
         : editingProvider && test.mutate({mode:"saved",code:editingProvider.code})}
       disabled={save.isPending || test.isPending || !canTest} loading={test.isPending}>
       {test.isPending ? "Probando…" : "Probar conexión"}
     </Button>
     {testingDraft && !canTest && <p className="field-help">{testHint}</p>}
     {(save.error || test.error) && <InlineNotice tone="danger">{save.error?.message ?? test.error?.message}</InlineNotice>}
    </ModalBody>
    <ModalFooter><ModalCancel/><Button type="submit" loading={save.isPending} icon="check">Guardar</Button></ModalFooter>
   </ModalForm>
  </Modal>}
 </>;
}
