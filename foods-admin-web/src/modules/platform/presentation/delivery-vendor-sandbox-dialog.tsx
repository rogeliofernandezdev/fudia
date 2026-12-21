"use client";

import {useState} from "react";
import {useMutation} from "@tanstack/react-query";
import {Button,FormField,InlineNotice,Input,Modal,ModalBody,ModalCancel,ModalFooter,ModalForm,Select} from "@/design-system";
import {testDeliveryVendor} from "../infrastructure/platform-api";

const results:Record<string,string>={
  authenticated:"El sandbox aceptó las credenciales.",
  store_verified:"El sandbox confirmó el acceso a la tienda.",
  store_not_found:"La tienda no aparece entre los comercios autorizados.",
  authentication_failed:"El sandbox rechazó las credenciales.",
  unreachable:"No pudimos llegar al sandbox.",
  invalid_response:"El sandbox respondió con un formato inesperado.",
  stores_unconfirmed:"El sandbox no confirmó el acceso a las tiendas.",
};

export function DeliveryVendorSandboxDialog({close}:{close:()=>void}) {
  const [vendor,setVendor]=useState<"rappi"|"pedidosya">("rappi");
  const [account,setAccount]=useState("");
  const [secret,setSecret]=useState("");
  const [store,setStore]=useState("");
  const check=useMutation({mutationFn:()=>testDeliveryVendor(vendor,{account,secret,store}),onSettled:()=>setSecret("")});
  return <Modal title="Probar sandbox" size="sm" onClose={close} busy={check.isPending}>
    <ModalForm onSubmit={(event)=>{event.preventDefault();if(!check.isPending) check.mutate()}}>
      <ModalBody>
        <FormField label="Proveedor"><Select value={vendor} disabled={check.isPending} onChange={(event)=>{
          setVendor(event.target.value==="rappi"?"rappi":"pedidosya");
          setAccount("");setSecret("");setStore("");check.reset();
        }}><option value="rappi">Rappi</option><option value="pedidosya">PedidosYa</option></Select></FormField>
        <FormField label={vendor==="rappi"?"Client ID":"Usuario del sandbox"}>
          <Input autoComplete="off" required value={account} maxLength={200} onChange={(event)=>setAccount(event.target.value)}/>
        </FormField>
        <FormField label={vendor==="rappi"?"Client secret":"Contraseña del sandbox"}>
          <Input type="password" autoComplete="new-password" required maxLength={512} value={secret} onChange={(event)=>setSecret(event.target.value)}/>
        </FormField>
        {vendor==="rappi" && <FormField label="Identificador de la tienda" optional>
          <Input value={store} maxLength={128} onChange={(event)=>setStore(event.target.value)}/>
        </FormField>}
        {check.data && <InlineNotice tone="info">{results[check.data.state] ?? "Revisa la respuesta del sandbox."}</InlineNotice>}
        {check.error && <InlineNotice tone="danger">{check.error.message}</InlineNotice>}
      </ModalBody>
      <ModalFooter><ModalCancel/><Button type="submit" loading={check.isPending}>Probar conexión</Button></ModalFooter>
    </ModalForm>
  </Modal>;
}
