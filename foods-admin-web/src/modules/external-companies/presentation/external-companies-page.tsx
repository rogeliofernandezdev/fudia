"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, ConfirmDialog, DataTable, EmptyState, ErrorState, FormField, InlineNotice, Input, PageHeader,
  Pagination, RowActionButton, Select, Status, TableSkeleton, Tabs, TabsBar, Tag,
} from "@/design-system";
import { useFeedback, useSession } from "@/providers";
import { newOperationKey } from "@/shared/api/idempotency";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { cacheConfirmedQuery, refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import type { Classification, ExternalCompany, ProfileStatus } from "../domain/types";
import {
  externalCompanySource, getClassifications, getExternalCompanies, saveClassification, setExternalCompanyStatus,
} from "../infrastructure/api";
import { ClassificationEditor, CompanyEditor } from "./external-company-editors";
import "./external-companies.css";

const pageSize = 20;
const companyColumns = ["Empresa", "Documento fiscal", "Clasificaciones", "Perfiles", "Estado"];
const typeColumns = ["Clasificación", "Origen", "Empresas", "Estado"];
const labels: Record<ProfileStatus, string> = {
  active: "Habilitado", inactive: "Inactivo", pending: "Pendiente",
};

function Profile({ name, status }: { name: string; status: ProfileStatus }) {
  return <div className="external-companies-profile">
    <span>{name}</span>
    <Status active={status === "active"}>{labels[status]}</Status>
  </div>;
}

export function ExternalCompaniesPage() {
  const { can } = useSession();
  const { notify } = useFeedback();
  const queryClient = useQueryClient();
  const canManage = can("third_parties.manage");
  const canClassify = can("third_parties.classify");
  const [tab, setTab] = useState("companies");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [company, setCompany] = useState<ExternalCompany | "new" | null>(null);
  const [classification, setClassification] = useState<Classification | "new" | null>(null);
  const [target, setTarget] = useState<ExternalCompany | Classification | null>(null);
  const [statusKey, setStatusKey] = useState(newOperationKey);
  const q = useDebouncedValue(search.trim());
  const filters = { page, pageSize, q, status, typeIds, options: true };
  const companies = useQuery({
    queryKey: ["external-companies", filters],
    queryFn: ({ signal }) => getExternalCompanies(filters, signal),
    enabled: tab === "companies",
    meta: { live: ["catalog", "purchases", "delivery", "access"] },
  });
  const types = useQuery({
    queryKey: ["external-company-types"],
    queryFn: ({ signal }) => getClassifications(signal),
    enabled: tab === "types",
    meta: { live: ["catalog", "access"] },
  });
  const refresh = () => void refreshQueriesAfterWrite(queryClient, [
    ["external-companies"], ["external-company-types"], ["benefit-companies"], ["benefits"], ["suppliers"],
  ]);
  const companySaved = (saved: ExternalCompany) => {
    const detailKey = ["external-company", saved.id];
    cacheConfirmedQuery(queryClient, detailKey, externalCompanySource(saved.id), saved);
    refresh();
    notify({ tone: "success", title: "Empresa guardada", message: saved.name });
  };
  const typeSaved = (saved: Classification) => {
    queryClient.setQueryData<Classification[]>(["external-company-types"], (previous) => {
      if (!previous) return previous;
      return [...previous.filter((item) => item.id !== saved.id), saved]
        .sort((a, b) => a.name.localeCompare(b.name, "es"));
    });
    void refreshQueriesAfterWrite(queryClient, [["external-companies"], ["benefit-companies"]]);
    notify({ tone: "success", title: "Clasificación guardada", message: saved.name });
  };
  const changeStatus = useMutation({
    mutationFn: async (item: ExternalCompany | Classification) => {
      if ("system" in item) {
        const saved = await saveClassification(item.id, {
          name: item.name, description: item.description, active: !item.active, version: item.version,
        }, statusKey);
        typeSaved(saved);
      } else {
        companySaved(await setExternalCompanyStatus(item, statusKey));
      }
    },
    onSuccess: () => setTarget(null),
  });
  const openStatus = (item: ExternalCompany | Classification) => {
    changeStatus.reset();
    setStatusKey(newOperationKey());
    setTarget(item);
  };
  const companyPanel = tab === "companies";
  const action = companyPanel
    ? canManage && <Button icon="plus" onClick={() => setCompany("new")}>Nueva empresa</Button>
    : canClassify && <Button icon="plus" onClick={() => setClassification("new")}>Nueva clasificación</Button>;

  return <>
    <PageHeader title="Empresas externas" />
    <TabsBar action={action}>
      <Tabs label="Empresas externas" value={tab} onChange={setTab} items={[
        { value: "companies", label: "Empresas", icon: "building" },
        { value: "types", label: "Clasificaciones", icon: "tag" },
      ]} />
    </TabsBar>
    {companyPanel ? <section className="panel">
      <div className="external-companies-filters">
        <FormField label="Buscar empresa">
          <Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            icon="search" placeholder="Razón social, nombre o documento" maxLength={180} />
        </FormField>
        <FormField label="Estado">
          <Select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">Todos</option><option value="active">Activas</option><option value="inactive">Inactivas</option>
          </Select>
        </FormField>
        {!!companies.data?.types.length && <details className="external-companies-type-filter">
          <summary>Clasificaciones{typeIds.length ? ` · ${typeIds.length}` : ""}</summary>
          <div className="external-companies-options">
            {companies.data.types.map((type) => <label key={type.id}>
              <input type="checkbox" checked={typeIds.includes(type.id)} onChange={(event) => {
                const checked = event.target.checked;
                setTypeIds((current) => checked ? [...current, type.id].sort() : current.filter((id) => id !== type.id));
                setPage(1);
              }} />
              {type.name}{!type.active && " · Inactiva"}
            </label>)}
          </div>
        </details>}
      </div>
      {companies.isPending ? <TableSkeleton columns={companyColumns} rows={5} actions={canManage} />
        : companies.isError ? <ErrorState title="No pudimos cargar las empresas" text={companies.error.message} onRetry={() => void companies.refetch()} />
        : !companies.data.items.length ? <EmptyState title="Sin empresas externas" text="Registra una empresa o ajusta los filtros de búsqueda." />
        : <>
          <DataTable label="Empresas externas" stickyActions={canManage}>
            <thead><tr><th>Empresa</th><th>Documento fiscal</th><th>Clasificaciones</th><th>Perfiles</th><th>Estado</th>{canManage && <th>Acciones</th>}</tr></thead>
            <tbody>{companies.data.items.map((item) => <tr key={item.id}>
              <td>{item.name}{item.tradeName && <small>{item.tradeName}</small>}</td>
              <td>{item.documentNumber ? `${item.country} · ${item.documentNumber}` : "Sin documento"}</td>
              <td><div className="external-companies-tags">{item.types.map((type) => <Tag key={type.id}>{type.name}{!type.active && " · Inactiva"}</Tag>)}</div></td>
              <td>{item.supplierStatus && <Profile name="Proveedor" status={item.supplierStatus} />}
                {item.deliveryStatus && <Profile name="Delivery" status={item.deliveryStatus} />}
                {!item.supplierStatus && !item.deliveryStatus && "—"}</td>
              <td><Status active={item.active}>{item.active ? "Activa" : "Inactiva"}</Status></td>
              {canManage && <td><div className="table-actions">
                <RowActionButton action="edit" onClick={() => setCompany(item)} />
                <RowActionButton action={item.active ? "deactivate" : "activate"} stateLabel={item.name} onClick={() => openStatus(item)} />
              </div></td>}
            </tr>)}</tbody>
          </DataTable>
          <Pagination page={page} size={pageSize} total={companies.data.total} onPage={setPage} />
        </>}
    </section> : <section className="panel">
      {types.isPending ? <TableSkeleton columns={typeColumns} rows={5} actions={canClassify} />
        : types.isError ? <ErrorState title="No pudimos cargar las clasificaciones" text={types.error.message} onRetry={() => void types.refetch()} />
        : !types.data.length ? <EmptyState title="Sin clasificaciones" text="Crea una clasificación para organizar tus empresas." />
        : <DataTable label="Clasificaciones" stickyActions={canClassify}>
          <thead><tr><th>Clasificación</th><th>Origen</th><th>Empresas</th><th>Estado</th>{canClassify && <th>Acciones</th>}</tr></thead>
          <tbody>{types.data.map((item) => <tr key={item.id}>
            <td>{item.name}{item.description && <small>{item.description}</small>}</td>
            <td><Tag>{item.system ? "Sistema" : "Personalizada"}</Tag></td>
            <td>{item.companyCount ?? 0}</td>
            <td><Status active={item.active}>{item.active ? "Activa" : "Inactiva"}</Status></td>
            {canClassify && <td>{!item.system && <div className="table-actions">
              <RowActionButton action="edit" onClick={() => setClassification(item)} />
              <RowActionButton action={item.active ? "deactivate" : "activate"} stateLabel={item.name} onClick={() => openStatus(item)} />
            </div>}</td>}
          </tr>)}</tbody>
        </DataTable>}
    </section>}

    {company && companies.data && <CompanyEditor
      initial={company === "new" ? undefined : company} canClassify={canClassify}
      countries={companies.data.countries} types={companies.data.types}
      defaultCountry={companies.data.defaultCountry}
      close={() => setCompany(null)} saved={(saved) => { companySaved(saved); setCompany(null); }} />}
    {classification && <ClassificationEditor initial={classification === "new" ? undefined : classification}
      current={types.data?.find((item) => classification !== "new" && item.id === classification.id)}
      close={() => setClassification(null)} saved={(saved) => { typeSaved(saved); setClassification(null); }} />}
    <ConfirmDialog
      open={Boolean(target)} title={target?.active ? "Desactivar registro" : "Reactivar registro"}
      subject={{ name: target?.name ?? "" }}
      description={target && "system" in target
        ? target.active ? `Se conserva la clasificación de ${target.companyCount ?? 0} empresas. Ya no podrá asignarse a otras empresas.`
          : "La clasificación volverá a estar disponible para nuevas asignaciones."
        : target?.active ? "Se bloquearán las nuevas operaciones y asignaciones de beneficios. El historial se conserva."
          : "La empresa volverá a estar disponible según sus perfiles y asociaciones vigentes."}
      tone={target?.active ? "danger" : "success"}
      confirmLabel={target?.active ? "Desactivar" : "Reactivar"}
      pending={changeStatus.isPending}
      onCancel={() => setTarget(null)}
      onConfirm={() => { if (target) changeStatus.mutate(target); }}
    >{changeStatus.error && <InlineNotice tone="danger">{changeStatus.error.message}</InlineNotice>}</ConfirmDialog>
  </>;
}
