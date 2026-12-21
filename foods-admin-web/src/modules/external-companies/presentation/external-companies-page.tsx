"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, ConfirmDialog, DataTable, EmptyState, ErrorState, Icon, IconButton, InlineNotice, Input, PageHeader,
  Pagination, RowActionButton, Select, Status, TableSkeleton, Tabs, TabsBar, Tag,
} from "@/design-system";
import { useFeedback, useSession } from "@/providers";
import { ConnectDeliveryDialog, ConnectionSettingsDialog, useDeliveryCatalog } from "@/modules/delivery-catalog";
import { newOperationKey } from "@/shared/api/idempotency";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { cacheConfirmedQuery, refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import type { Classification, ExternalCompany, ProfileStatus } from "../domain/types";
import {
  externalCompanySource, getClassifications, getExternalCompanies, saveClassification, setExternalCompanyStatus,
} from "../infrastructure/api";
import { ClassificationEditor, CompanyEditor } from "./external-company-editors";
import "./external-companies.css";

const companyColumns = ["Empresa", "Documento fiscal", "Clasificaciones", "Perfiles", "Estado"];
const typeColumns = ["Clasificación", "Origen", "Empresas", "Estado"];
const profileLabels: Record<ProfileStatus, string> = {
  active: "Habilitado", inactive: "Inactivo", pending: "Pendiente",
};
const profileTones: Record<ProfileStatus, "green" | "orange" | "gray"> = {
  active: "green", pending: "orange", inactive: "gray",
};

function Profile({ name, status }: { name: string; status: ProfileStatus }) {
  return <div className="external-companies-profile">
    <span>{name}</span>
    <Status tone={profileTones[status]}>{profileLabels[status]}</Status>
  </div>;
}

export function ExternalCompaniesPage() {
  const { can, location } = useSession();
  const { notify } = useFeedback();
  const queryClient = useQueryClient();
  const canManage = can("third_parties.manage");
  const canClassify = can("third_parties.classify");
  const [tab, setTab] = useState("companies");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [company, setCompany] = useState<ExternalCompany | "new" | null>(null);
  const [pairing, setPairing] = useState<{ company: ExternalCompany; locationId: string } | null>(null);
  const [integration, setIntegration] = useState<{ company: ExternalCompany; locationId: string } | null>(null);
  const [classification, setClassification] = useState<Classification | "new" | null>(null);
  const [target, setTarget] = useState<ExternalCompany | Classification | null>(null);
  const [statusKey, setStatusKey] = useState(newOperationKey);
  const q = useDebouncedValue(search.trim());
  const filters = { page, pageSize: size, q, status, options: true };
  const deliveryCatalog = useDeliveryCatalog(location?.id, tab === "companies" && canManage);
  const connections = deliveryCatalog.data?.connections ?? [];
  const providers = deliveryCatalog.data?.providers ?? [];
  const linkedCompanies = new Map(connections.map((link) => [link.companyId,link]));
  const managedConnection = integration && location?.id === integration.locationId ? linkedCompanies.get(integration.company.id) : undefined;
  const linkedProviders = new Set(connections.map(({ provider }) => provider));
  const availableProviders = providers.filter(({ code }) => !linkedProviders.has(code));
  const deliveryAvailability = deliveryCatalog.isError ? "error"
    : deliveryCatalog.isPending ? "checking"
    : availableProviders.length ? "available" : providers.length ? "linked" : "disabled";

  const canPairCompany = (item: ExternalCompany) => canManage && !linkedCompanies.has(item.id) && item.active &&
    item.types.some((type) => type.system && type.active && type.name.toLowerCase() === "delivery");

  const openPairing = (item: ExternalCompany) => {
    if (!location || !canPairCompany(item)) return;
    setCompany(null);
    setPairing({ company: item, locationId: location.id });
  };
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
  const clearFilters = () => {
    setSearch("");
    setStatus("");
    setPage(1);
  };
  const companyPanel = tab === "companies";
  const filtered = Boolean(q || status);
  const companyTableColumns = canManage ? [...companyColumns, "Acciones"] : companyColumns;
  const typeTableColumns = canClassify ? [...typeColumns, "Acciones"] : typeColumns;
  const action = companyPanel
    ? canManage && <Button icon="plus" onClick={() => setCompany("new")}>Nueva empresa</Button>
    : canClassify && <Button icon="plus" onClick={() => setClassification("new")}>Nueva clasificación</Button>;

  return <>
    <PageHeader
      title="Empresas externas"
      description="Directorio maestro de proveedores, convenios y socios de delivery."
    />
    <TabsBar action={action}>
      <Tabs label="Empresas externas" value={tab} onChange={setTab} items={[
        { value: "companies", label: "Empresas", icon: "building" },
        { value: "types", label: "Clasificaciones", icon: "tag" },
      ]} />
    </TabsBar>
    {companyPanel ? <section className="panel management standardized-management external-companies-panel">
      <div className="toolbar external-companies-toolbar">
        <label className="ds-input-shell ds-search-field">
          <Icon name="search" size={18} />
          <Input
            type="text"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            placeholder="Buscar por razón social, nombre comercial o documento…"
            aria-label="Buscar empresa"
            maxLength={180}
          />
        </label>
        <Select chip aria-label="Filtrar por estado" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="">Todos los estados</option>
          <option value="active">Activas</option>
          <option value="inactive">Inactivas</option>
        </Select>
      </div>
      {companies.isPending ? <TableSkeleton columns={companyTableColumns} rows={5} lead={false} actions={canManage} label="Cargando empresas externas" />
        : companies.isError ? <ErrorState title="No pudimos cargar las empresas" text={companies.error.message} onRetry={() => void companies.refetch()} retrying={companies.isFetching} />
        : !companies.data.items.length ? (filtered
          ? <EmptyState
            icon="search"
            title="Sin coincidencias"
            text="No hay empresas que coincidan con la búsqueda o los filtros."
            action={<Button kind="secondary" onClick={clearFilters}>Limpiar filtros</Button>}
          />
          : <EmptyState
            icon="building"
            title="Aún no hay empresas externas"
            text={canManage ? "Registra la primera empresa para centralizar proveedores, convenios y socios de delivery." : "Las empresas registradas aparecerán aquí."}
            action={canManage ? <Button icon="plus" onClick={() => setCompany("new")}>Nueva empresa</Button> : undefined}
          />)
        : <>
          <DataTable label="Empresas externas" containerClassName="hover-scroll" className="external-companies-table" stickyActions={canManage}>
            <thead><tr>{companyTableColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
            <tbody>{companies.data.items.map((item, index) => <tr className={index % 2 ? "alternate" : ""} key={item.id}>
              <td><b>{item.name}</b>{item.tradeName && <small>{item.tradeName}</small>}</td>
              <td>{item.documentNumber
                ? <span className="tabular">{item.documentNumber}</span>
                : <span className="external-companies-muted">Sin documento</span>}</td>
              <td><div className="external-companies-tags">{item.types.length
                ? item.types.map((type) => <Tag key={type.id}>{type.name}{!type.active && " · Inactiva"}</Tag>)
                : <span className="external-companies-muted">Sin clasificación</span>}</div></td>
              <td><div className="external-companies-profiles">
                {item.supplierStatus && <Profile name="Proveedor" status={item.supplierStatus} />}
                {item.deliveryStatus && <Profile name="Delivery" status={item.deliveryStatus} />}
                {linkedCompanies.has(item.id) && <Status active={linkedCompanies.get(item.id)?.active !== false}>{linkedCompanies.get(item.id)?.active === false ? "Integración pausada" : "Delivery conectado"}</Status>}
                {!item.supplierStatus && !item.deliveryStatus && <span className="external-companies-muted">—</span>}
              </div></td>
              <td><Status active={item.active}>{item.active ? "Activa" : "Inactiva"}</Status></td>
              {canManage && <td><div className="table-actions">
                {location && canPairCompany(item) &&
                  <IconButton icon="link" label="Conectar delivery" onClick={() => openPairing(item)} />}
                {location && linkedCompanies.has(item.id) && <IconButton icon="link" label="Administrar integración" onClick={() => setIntegration({company:item, locationId:location.id})}/> }
                <RowActionButton action="edit" onClick={() => setCompany(item)} />
                <RowActionButton action={item.active ? "deactivate" : "activate"} stateLabel={`Estado de ${item.name}`} onClick={() => openStatus(item)} />
              </div></td>}
            </tr>)}</tbody>
          </DataTable>
          <Pagination page={page} size={size} total={companies.data.total} onPage={setPage} onSize={(value) => { setSize(value); setPage(1); }} />
        </>}
    </section> : <section className="panel management standardized-management external-companies-panel">
      {types.isPending ? <TableSkeleton columns={typeTableColumns} rows={5} lead={false} actions={canClassify} label="Cargando clasificaciones" />
        : types.isError ? <ErrorState title="No pudimos cargar las clasificaciones" text={types.error.message} onRetry={() => void types.refetch()} retrying={types.isFetching} />
        : !types.data.length ? <EmptyState
          icon="tag"
          title="Aún no hay clasificaciones"
          text={canClassify ? "Crea una clasificación para organizar tus empresas externas." : "Las clasificaciones disponibles aparecerán aquí."}
          action={canClassify ? <Button icon="plus" onClick={() => setClassification("new")}>Nueva clasificación</Button> : undefined}
        />
        : <DataTable label="Clasificaciones" containerClassName="hover-scroll" className="external-companies-types-table" stickyActions={canClassify}>
          <thead><tr>{typeTableColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
          <tbody>{types.data.map((item, index) => <tr className={index % 2 ? "alternate" : ""} key={item.id}>
            <td><b>{item.name}</b>{item.description && <small>{item.description}</small>}</td>
            <td><Tag icon={item.system ? "lock" : "tag"}>{item.system ? "Sistema" : "Personalizada"}</Tag></td>
            <td><span className="table-amount tabular">{item.companyCount ?? 0}</span></td>
            <td><Status active={item.active}>{item.active ? "Activa" : "Inactiva"}</Status></td>
            {canClassify && <td>{!item.system && <div className="table-actions">
              <RowActionButton action="edit" onClick={() => setClassification(item)} />
              <RowActionButton action={item.active ? "deactivate" : "activate"} stateLabel={`Estado de ${item.name}`} onClick={() => openStatus(item)} />
            </div>}</td>}
          </tr>)}</tbody>
        </DataTable>}
    </section>}

    {canManage && managedConnection && integration && <ConnectionSettingsDialog connection={managedConnection}
      companyName={integration.company.name} close={() => setIntegration(null)} />}
    {canManage && location && pairing?.locationId === location.id && !linkedCompanies.has(pairing.company.id) &&
      <ConnectDeliveryDialog company={pairing.company} locationName={location.name}
        availability={deliveryAvailability} providers={availableProviders} close={() => setPairing(null)} />}
    {company && companies.data && <CompanyEditor
      initial={company === "new" ? undefined : company} canClassify={canClassify}
      connectDelivery={location && company !== "new" && canPairCompany(company) ? () => openPairing(company) : undefined}
      countries={companies.data.countries} types={companies.data.types}
      defaultCountry={companies.data.defaultCountry}
      close={() => setCompany(null)} saved={(saved) => { companySaved(saved); setCompany(null); }} />}
    {classification && <ClassificationEditor initial={classification === "new" ? undefined : classification}
      current={types.data?.find((item) => classification !== "new" && item.id === classification.id)}
      close={() => setClassification(null)} saved={(saved) => { typeSaved(saved); setClassification(null); }} />}
    <ConfirmDialog
      open={Boolean(target)}
      title={target && "system" in target
        ? target.active ? "Desactivar clasificación" : "Reactivar clasificación"
        : target?.active ? "Desactivar empresa" : "Reactivar empresa"}
      subject={target ? { label: "system" in target ? "Clasificación" : "Empresa", name: target.name } : undefined}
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
