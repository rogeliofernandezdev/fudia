"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
 Button, DataTable, EmptyState, ErrorState, FormField, InlineNotice, Modal,
 ModalBody, ModalCancel, ModalFooter, ModalForm, Pagination, RadioCheck, SearchField,
 Select, TableSkeleton, Tabs,
} from "@/design-system";
import { useFeedback, useSession } from "@/providers";
import { getBenefitCompanies } from "@/modules/external-companies";
import { newOperationKey } from "@/shared/api/idempotency";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import type { BenefitMemberChange, BenefitWorkspace } from "../domain/types";
import { saveGroupMembers } from "../infrastructure/benefits-api";
import "./benefits.css";

const pageSize = 5;
const selectionKey = (kind: string, id: string) => (kind === "staff" ? "staff" : "external") + ":" + id;

export function GroupMembersDialog({ groupId, workspace, close, saved }: {
 groupId: string;
 workspace: BenefitWorkspace;
 close: () => void;
 saved: () => void | Promise<unknown>;
}) {
 const { can } = useSession();
 const { notify } = useFeedback();
 const [search, setSearch] = useState("");
 const [subjectKind, setSubjectKind] = useState("staff");
 const [classFilter, setClassFilter] = useState("");
 const [page, setPage] = useState(1);
 const [key, setKey] = useState(newOperationKey);
 const [draft, setDraft] = useState<Record<string, BenefitMemberChange>>({});
 const group = workspace.groups.find((entry) => entry.id === groupId);
 const canAssociate = can("benefits.associate");
 const external = subjectKind === "external";
 const q = useDebouncedValue(search.trim());
 const filters = { q, page, pageSize, typeIds: classFilter ? [classFilter] : [], options: true };
 const companies = useQuery({
  queryKey: ["benefit-companies", filters],
  queryFn: ({ signal }) => getBenefitCompanies(filters, signal),
  enabled: external && canAssociate && Boolean(group?.active),
  staleTime: Infinity,
  meta: { live: ["catalog", "access"] },
 });
 const current = new Map(workspace.members.map((member) => [selectionKey(member.kind, member.subjectId), member]));
 const members = workspace.members.filter((entry) => entry.groupId === groupId && entry.active);
 const visibleMembers = members.filter((entry) => entry.kind === (external ? "supplier" : "staff"));
 const active = new Set(members.map((entry) => selectionKey(entry.kind, entry.subjectId)));
 const matchesSearch = (name: string, document: string, term: string) =>
  (name + " " + document).toLocaleLowerCase().includes(term.toLocaleLowerCase());
 const personnel = [...new Map([
  ...visibleMembers,
  ...(canAssociate && group?.active && search.trim()
   ? workspace.subjects.filter((entry) => entry.kind === "staff" && entry.active) : []),
 ].map((entry) => [entry.subjectId, entry])).values()]
  .filter((entry) => matchesSearch(entry.name, entry.document, search.trim()));
 const companyOptions = [...new Map([
  ...(!classFilter ? visibleMembers.filter((entry) => matchesSearch(entry.name, entry.document, q))
   .map((entry) => ({ id: entry.subjectId, name: entry.name, documentNumber: entry.document })) : []),
  ...(canAssociate && group?.active ? companies.data?.items ?? [] : []),
 ].map((entry) => [entry.id, entry])).values()];
 const changes = Object.values(draft);
 const conflict = changes.some((change) => {
  const member = current.get(selectionKey(change.kind, change.subjectId));
  return (member?.groupId ?? "") !== change.expectedGroupId || Boolean(member?.active) !== change.expectedActive;
 });
 const save = useMutation({
  retry: false,
  mutationFn: () => saveGroupMembers(groupId, changes, key),
  onSuccess: async () => {
   await saved();
   setDraft({});
   close();
   notify({
    tone: "success",
    title: "Beneficiarios guardados",
    message: `Se guardaron los beneficiarios de «${group?.name ?? ""}».`,
   });
  },
 });
 const canSave = canAssociate && Boolean(group) && changes.length > 0 && !conflict
  && (Boolean(group?.active) || !changes.some((change) => change.active));
 const checked = (kind: string, id: string) => draft[selectionKey(kind, id)]?.active ?? active.has(selectionKey(kind, id));
 function toggle(kind: "staff" | "external", id: string, value: boolean) {
  if (save.isPending || !canAssociate) return;
  const idKey = selectionKey(kind, id);
  const member = current.get(idKey);
  const persisted = member?.groupId === groupId && member.active;
  setDraft((previous) => {
   const next = { ...previous };
   if (value === Boolean(persisted)) delete next[idKey];
   else next[idKey] = { kind, subjectId: id, active: value,
    expectedGroupId: member?.groupId ?? "", expectedActive: Boolean(member?.active) };
   return next;
  });
  setKey(newOperationKey());
  if (save.error) save.reset();
 }

 return <Modal title={"Beneficiarios · " + (group?.name ?? "")} size="md" onClose={close}
  busy={save.isPending} dirty={changes.length > 0}>
  <div className="benefit-modal-tabs">
   <Tabs label="Tipo de beneficiario" value={subjectKind} onChange={(value) => {
    if (save.isPending) return;
    setSubjectKind(value); setSearch(""); setClassFilter(""); setPage(1);
   }} items={[
    { value: "staff", label: "Personal", icon: "users", count: members.filter((entry) => entry.kind === "staff").length },
    { value: "external", label: "Empresas externas", icon: "building", count: members.filter((entry) => entry.kind === "supplier").length },
   ]} />
  </div>
  <ModalForm onSubmit={(event) => { event.preventDefault(); if (canSave && !save.isPending) save.mutate(); }} inert={save.isPending}>
   <ModalBody className="beneficiary-members-body">
    {!group?.active && <InlineNotice tone="warning">Activa este grupo para asociar nuevos beneficiarios.</InlineNotice>}
    {conflict && !save.isPending && <InlineNotice tone="warning">Las asociaciones cambiaron. Conservamos tu selección. Vuelve a marcar los registros afectados para revisar el cambio antes de guardar.</InlineNotice>}
    <section className="beneficiary-members-section" aria-label="Seleccionar beneficiarios">
     {canAssociate && group?.active && <div className={"beneficiary-members-filters" + (external && companies.data?.types.length ? " has-classification" : "")}>
      <FormField label="Buscar beneficiario" as="div"><SearchField label="Buscar beneficiario" value={search}
       onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={external ? "Nombre o documento" : "Nombre o documento del personal"} /></FormField>
      {external && Boolean(companies.data?.types.length) && <FormField label="Clasificación">
       <Select value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setPage(1); }}><option value="">Todas</option>
        {companies.data!.types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
       </Select>
      </FormField>}
     </div>}
     {external ? <>
       {companies.isLoading && <TableSkeleton columns={["Empresa"]} rows={3} lead={false} />}
       {companies.isError && <ErrorState title="No pudimos buscar empresas" text={companies.error.message} onRetry={() => void companies.refetch()} />}
       {companyOptions.length ? <DataTable label="Empresas externas" className="beneficiary-members-table">
        <thead><tr><th>Empresa</th></tr></thead><tbody>{companyOptions.map((company) => <tr key={company.id}><td>
         <RadioCheck label={company.name} description={company.documentNumber || undefined} checked={checked("external", company.id)} disabled={save.isPending || !canAssociate}
          onChange={(value) => toggle("external", company.id, value)} />
        </td></tr>)}</tbody>
       </DataTable> : !companies.isLoading && !companies.isError && <EmptyState title="Sin empresas disponibles" text="Ajusta los filtros o registra una empresa en Configuración › Empresas externas." />}
       {canAssociate && group?.active && companies.data && companies.data.total > pageSize && <Pagination page={page} size={pageSize} total={companies.data.total} onPage={setPage} mode="compact" />}
      </>
      : !personnel.length ? search.trim() ? <EmptyState title="Sin coincidencias" text="Prueba con otro nombre o documento." />
       : <p className="field-help beneficiary-members-hint">Busca personal por nombre o documento para asociarlo.</p>
        : <><DataTable label="Personal" className="beneficiary-members-table">
         <thead><tr><th>Personal</th></tr></thead><tbody>{personnel.slice((page - 1) * pageSize, page * pageSize).map((person) => <tr key={person.subjectId}><td>
          <RadioCheck label={person.name} description={person.document || undefined} checked={checked("staff", person.subjectId)} disabled={save.isPending || !canAssociate}
           onChange={(value) => toggle("staff", person.subjectId, value)} />
         </td></tr>)}</tbody>
        </DataTable>
        {personnel.length > pageSize && <Pagination page={page} size={pageSize} total={personnel.length} onPage={setPage} mode="compact" />}
        </>}
    </section>
    {save.error && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
   </ModalBody>
   {canAssociate && <ModalFooter><ModalCancel /><Button type="submit" icon="check" loading={save.isPending} disabled={save.isPending || !canSave}>
    {save.isPending ? "Guardando…" : "Guardar"}</Button></ModalFooter>}
  </ModalForm>
 </Modal>;
}
