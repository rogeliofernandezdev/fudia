"use client";
import {useState} from "react";
import {useMutation,useQueryClient} from "@tanstack/react-query";
import {Button,FormField,InlineNotice,Input,Modal,ModalBody,ModalFooter} from "@/design-system";
import {useFeedback} from "@/providers";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {saveStaff} from "../infrastructure/identity-api";
import type {StaffMember} from "../domain/types";
export function BasicPersonDialog({initial,close}:{initial:StaffMember|null;close:()=>void}){
 const qc=useQueryClient();const[name,setName]=useState(initial?.fullName??""),[document,setDocument]=useState(initial?.employment?.document??""),[contact,setContact]=useState(initial?.employment?.contact??"");
 const {notify}=useFeedback();
 const save=useMutation({
  retry:false,
  mutationFn:(fullName:string)=>saveStaff(initial?.id??"",{fullName,person:{document,contact,active:initial?.active??true}}),
  onSuccess:(_,fullName)=>{
   notify({
    tone:"success",
    title:initial?"Integrante actualizado":"Integrante registrado",
    message:initial?`Se guardaron los cambios de «${fullName}».`:`«${fullName}» quedó registrado en Personal.`,
   });
   void refreshQueriesAfterWrite(qc,[["staff"],["benefits"]]);
  },
 });
 return <Modal title={initial?"Editar integrante sin asistencia":"Registrar integrante sin acceso"} onClose={close} busy={save.isPending}><ModalBody><div className="form-sections-flow"><FormField label="Nombres y apellidos"><Input value={name} onChange={e=>setName(e.target.value)} maxLength={160}/></FormField><FormField label="Documento (opcional)"><Input value={document} onChange={e=>setDocument(e.target.value)} maxLength={32}/></FormField><FormField label="Contacto (opcional)"><Input value={contact} onChange={e=>setContact(e.target.value)} maxLength={180}/></FormField><p className="form-help">Se registra en Personal sin crear usuario, horarios ni condiciones de asistencia.</p>{save.error&&<InlineNotice tone="danger">{save.error.message}</InlineNotice>}</div></ModalBody><ModalFooter><Button action="cancel" onClick={close}>Cancelar</Button><Button disabled={save.isPending||name.trim().length<2} onClick={()=>save.mutate(name.trim())}>Guardar</Button></ModalFooter></Modal>
}
