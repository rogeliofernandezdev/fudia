"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  InlineNotice,
  Input,
  Modal,
  ModalBody,
  ModalCancel,
  ModalFooter,
  ModalForm,
  MoneyInput,
  PageHeader,
  Pagination,
  RowActionButton,
  Select,
  Skeleton,
  Status,
  TableSkeleton,
  Tabs,
  TabsBar,
  Textarea,
} from "@/design-system";
import { useFeedback, useMoney, useSession } from "@/providers";
import { newOperationKey } from "@/shared/api/idempotency";
import { useClientPagination } from "@/shared/hooks/use-client-pagination";
import { refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import {
  getBenefitReport,
  getBenefits,
  registerExternal,
  saveGroup,
  saveMember,
  updateExternal,
} from "../infrastructure/benefits-api";
import type {
  BenefitGroup,
  BenefitMember,
  BenefitWorkspace,
  ExternalBeneficiary,
} from "../domain/types";
import { benefitGroupResolver, externalBeneficiaryResolver, type BenefitGroupDraft, type ExternalBeneficiaryDraft } from "../domain/benefit-schema";
import "./benefits.css";

const groupColumns = ["Grupo", "Descuento", "Beneficiarios", "Estado", "Acciones"];
const externalColumns = ["Empresa", "Grupo de descuento", "RUC", "Estado"];
const externalManageColumns = [...externalColumns, "Acciones"];

function isClientError(error: unknown) {
  return Boolean(
    error &&
      typeof error === "object" &&
      "status" in error &&
      Number((error as { status?: unknown }).status) >= 400 &&
      Number((error as { status?: unknown }).status) < 500,
  );
}

function defaultRange() {
  const today = new Date();
  const to = today.toISOString().slice(0, 10);
  const start = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  return { from: start, to };
}

export function BenefitsPage() {
  const { can } = useSession();
  const money = useMoney();
  const qc = useQueryClient();
  const initialDates = defaultRange();
  const [tab, setTab] = useState("groups");
  const [reportView, setReportView] = useState<"entries" | "summary">("entries");
  const [draft, setDraft] = useState<Partial<BenefitGroup> | null>(null);
  const [groupId, setGroupId] = useState("");
  const [externalDraft, setExternalDraft] = useState<Partial<ExternalBeneficiary> | null>(null);
  const [statusTarget, setStatusTarget] = useState<
    { kind: "group"; item: BenefitGroup } | { kind: "external"; item: ExternalBeneficiary } | null
  >(null);
  const [statusKey, setStatusKey] = useState(newOperationKey);
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [from, setFrom] = useState(initialDates.from);
  const [to, setTo] = useState(initialDates.to);

  const workspace = useQuery({
    queryKey: ["benefits"],
    queryFn: ({ signal }) => getBenefits(signal),
    meta: { live: ["catalog", "attendance", "purchases", "access"] },
  });
  const report = useQuery({
    queryKey: ["benefit-report", from, to],
    queryFn: ({ signal }) => getBenefitReport(from, to, signal),
    enabled: tab === "report" && Boolean(from && to),
    meta: { live: ["orders", "payments"], liveThrottle: 15000 },
  });

  const refresh = () => void refreshQueriesAfterWrite(qc, [["benefits"]]);
  const groups = workspace.data?.groups ?? [];
  const externals = workspace.data?.externals ?? [];
  const groupsPage = useClientPagination(groups);
  const externalsPage = useClientPagination(externals);
  const canManageGroups = can("benefits.manage");
  const canManageExternals = can("benefits.associate");
  const companyColumns = canManageExternals ? externalManageColumns : externalColumns;
  const memberCounts = new Map<string, number>();
  for (const member of workspace.data?.members ?? []) {
    if (member.active) memberCounts.set(member.groupId, (memberCounts.get(member.groupId) ?? 0) + 1);
  }
  const changeStatus = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!statusTarget) return;
      const current = statusTarget.kind === "group"
        ? groups.find((group) => group.id === statusTarget.item.id)
        : externals.find((external) => external.id === statusTarget.item.id);
      if (!current || current.active !== statusTarget.item.active) {
        throw new Error("El estado cambió. Cancela y revisa el registro antes de continuar.");
      }
      if (statusTarget.kind === "group") {
        const group = current as BenefitGroup;
        return saveGroup({ ...group, active: !group.active }, statusKey);
      }
      const external = current as ExternalBeneficiary;
      return updateExternal(external.id, {
        name: external.name, taxId: external.taxId, email: external.email,
        phone: external.phone, active: !external.active,
      }, statusKey);
    },
    onSuccess: () => {
      setStatusTarget(null);
      setStatusKey(newOperationKey());
      refresh();
    },
    onError: (error) => {
      if (isClientError(error)) setStatusKey(newOperationKey());
    },
  });

  function requestStatus(target: NonNullable<typeof statusTarget>) {
    changeStatus.reset();
    setStatusKey(newOperationKey());
    setStatusTarget(target);
  }

  const filteredEntries = (report.data?.entries ?? []).filter((e) => {
    if (kindFilter === "discount" && (e.kind !== "discount" || e.voided)) return false;
    if (kindFilter === "courtesy" && (e.kind !== "courtesy" || e.voided)) return false;
    if (kindFilter === "voided" && !e.voided) return false;
    if (!search.trim()) return true;
    const text = `${e.orderCode} ${e.group} ${e.beneficiary} ${e.cashier} ${e.reason}`.toLowerCase();
    return text.includes(search.toLowerCase());
  });

  const primaryAction =
    tab === "groups" && canManageGroups ? (
      <Button
        icon="plus"
        onClick={() =>
          setDraft({ name: "", description: "", percentage: "", active: true, version: "" })
        }
      >
        Nuevo grupo
      </Button>
    ) : tab === "externals" && canManageExternals ? (
      <Button
        icon="plus"
        onClick={() => setExternalDraft({ name: "", taxId: "", email: "", phone: "", active: true })}
      >
        Nueva empresa
      </Button>
    ) : null;

  return (
    <>
      <PageHeader
        title="Beneficios"
        description="Grupos de descuento, empresas externas y cortesías."
      />
      <TabsBar action={primaryAction}>
        <Tabs
          label="Administración de beneficios"
          value={tab}
          onChange={setTab}
          items={[
            { value: "groups", label: "Grupos", icon: "users", count: groups.length },
            { value: "externals", label: "Empresas externas", icon: "building", count: externals.length },
            { value: "history", label: "Historial", icon: "clock" },
            ...(can("benefits.report") ? [{ value: "report", label: "Reporte", icon: "trendingUp" as const }] : []),
          ]}
        />
      </TabsBar>

      <section className={tab === "groups" || tab === "externals" ? "panel" : "panel benefits-panel"}>
        {tab === "report" ? (
          <>
            <div className="benefits-report-controls">
              <FormField label="Desde">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </FormField>
              <FormField label="Hasta">
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} min={from} />
              </FormField>
              <div className="benefit-segmented" role="group" aria-label="Vista del reporte">
                <button
                  type="button"
                  className={reportView === "entries" ? "active" : ""}
                  onClick={() => setReportView("entries")}
                >
                  Movimientos
                </button>
                <button
                  type="button"
                  className={reportView === "summary" ? "active" : ""}
                  onClick={() => setReportView("summary")}
                >
                  Resumen
                </button>
              </div>
            </div>

            {report.isPending ? (
              <Skeleton className="benefits-loading" />
            ) : report.isError ? (
              <ErrorState
                title="No pudimos cargar el reporte"
                text={report.error.message}
                onRetry={() => void report.refetch()}
              />
            ) : (
              report.data && (
                <>
                  <dl className="benefits-facts">
                    <div>
                      <dt>Descuentos comerciales</dt>
                      <dd>{money(Number(report.data.discounts))}</dd>
                    </div>
                    <div>
                      <dt>Valor comercial de cortesías</dt>
                      <dd>{money(Number(report.data.courtesies))}</dd>
                    </div>
                    <div>
                      <dt>Costo real de cortesías</dt>
                      <dd>{money(Number(report.data.knownCourtesyCost))}</dd>
                    </div>
                  </dl>

                  {report.data.unknownCostLines > 0 && (
                    <InlineNotice tone="warning">
                      {report.data.unknownCostLines} línea(s) de cortesía sin costo histórico disponible.
                    </InlineNotice>
                  )}

                  {reportView === "summary" ? (
                    <div className="benefits-breakdowns">
                      {Boolean(report.data.byGroup?.length) && (
                        <section className="benefits-breakdown-card">
                          <h3 className="modal-section-title">Por grupo</h3>
                          <ul>
                            {report.data.byGroup!.map((row, idx) => (
                              <li key={`${row.group}-${idx}`}>
                                <span>{row.group} ({row.count})</span>
                                <strong>{money(Number(row.amount))}</strong>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      {Boolean(report.data.byBeneficiary?.length) && (
                        <section className="benefits-breakdown-card">
                          <h3 className="modal-section-title">Por beneficiario</h3>
                          <ul>
                            {report.data.byBeneficiary!.map((row, idx) => (
                              <li key={`${row.beneficiary}-${idx}`}>
                                <span>{row.beneficiary} ({row.count})</span>
                                <strong>{money(Number(row.amount))}</strong>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      {Boolean(report.data.byCashier?.length) && (
                        <section className="benefits-breakdown-card">
                          <h3 className="modal-section-title">Por cajero</h3>
                          <ul>
                            {report.data.byCashier!.map((row, idx) => (
                              <li key={`${row.cashier}-${idx}`}>
                                <span>{row.cashier}</span>
                                <strong>{money(Number(row.discounts) + Number(row.courtesies))}</strong>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      {Boolean(report.data.topCourtesyProducts?.length) && (
                        <section className="benefits-breakdown-card">
                          <h3 className="modal-section-title">Productos con más cortesías</h3>
                          <ul>
                            {report.data.topCourtesyProducts!.slice(0, 6).map((row, idx) => (
                              <li key={`${row.name}-${idx}`}>
                                <span>{row.name} ({row.qty})</span>
                                <strong>{money(Number(row.amount))}</strong>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      {Boolean(report.data.topReasons?.length) && (
                        <section className="benefits-breakdown-card">
                          <h3 className="modal-section-title">Motivos frecuentes</h3>
                          <ul>
                            {report.data.topReasons!.map((row, idx) => (
                              <li key={`${row.reason}-${idx}`}>
                                <span>{row.reason} ({row.count})</span>
                                <strong>{money(Number(row.amount))}</strong>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="form-grid">
                        <Input
                          icon="search"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Buscar por pedido, beneficiario o cajero…"
                        />
                        <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
                          <option value="all">Todos los movimientos</option>
                          <option value="discount">Solo descuentos</option>
                          <option value="courtesy">Solo cortesías</option>
                          <option value="voided">Solo anulados</option>
                        </Select>
                      </div>
                      {!filteredEntries.length ? (
                        <EmptyState
                          title="Sin movimientos en este período"
                          text="Los descuentos y cortesías del local aparecerán aquí."
                        />
                      ) : (
                        filteredEntries.map((e) => (
                          <article className="benefit-applied" key={e.id}>
                            <div className="benefit-applied-head">
                              <strong>
                                {e.kind === "courtesy" ? "Cortesía" : e.group} · Pedido {e.orderCode}
                              </strong>
                              <strong>{money(Number(e.amount))}</strong>
                            </div>
                            <p>
                              {e.beneficiary || e.reason} · {e.cashier}
                              {e.authorizedBy && e.authorizedBy !== e.cashier ? ` · Autorizó: ${e.authorizedBy}` : ""}
                              {" · "}
                              {new Date(e.createdAt).toLocaleString("es-PE")}
                              {e.voided ? ` · Anulado` : ""}
                            </p>
                          </article>
                        ))
                      )}
                    </>
                  )}
                </>
              )
            )}
          </>
        ) : workspace.isPending ? (
          tab === "history" ? (
            <Skeleton className="benefits-loading" />
          ) : (
            <TableSkeleton
              columns={tab === "groups" ? groupColumns : companyColumns}
              label={tab === "groups" ? "Cargando grupos de descuento" : "Cargando empresas externas"}
              lead={false}
              actions={tab === "groups" || canManageExternals}
            />
          )
        ) : workspace.isError ? (
          <ErrorState
            title="No pudimos cargar los beneficios"
            text={workspace.error.message}
            onRetry={() => void workspace.refetch()}
            retrying={workspace.isFetching}
          />
        ) : tab === "history" ? (
          !workspace.data.history.length ? (
            <EmptyState
              title="Sin modificaciones"
              text="Los cambios de grupos y asociaciones aparecerán aquí."
            />
          ) : (
            workspace.data.history.map((e, i) => {
              const before = (e.before ?? {}) as Record<string, unknown>;
              const after = (e.after ?? {}) as Record<string, unknown>;
              return (
                <article className="benefit-applied" key={`${e.createdAt}-${i}`}>
                  <div className="benefit-applied-head">
                    <strong>
                      {({
                        "group.created": "Grupo creado",
                        "group.updated": "Grupo actualizado",
                        "member.updated": "Asociación actualizada",
                        "benefit.applied": "Beneficio aplicado",
                        "benefit.voided": "Beneficio anulado",
                      } as Record<string, string>)[e.action] ?? "Cambio"}{" "}
                      · {e.name}
                    </strong>
                    <small>{new Date(e.createdAt).toLocaleString("es-PE")}</small>
                  </div>
                  <p>
                    {e.actor}
                    {e.action.startsWith("group.")
                      ? ` · ${String(before.percentage ?? "—")} → ${String(after.percentage ?? "—")} %`
                      : ""}
                  </p>
                </article>
              );
            })
          )
        ) : tab === "externals" ? (
          !externals.length ? (
            <EmptyState
              icon="building"
              title="Aún no hay empresas externas"
              text="Registra una empresa para asociarla a un grupo de descuento."
              action={primaryAction}
            />
          ) : (
            <>
              <DataTable label="Empresas externas">
                <thead><tr>{companyColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
                <tbody>
                  {externalsPage.rows.map((ext) => (
                    <tr key={ext.id}>
                      <td className="max-w-(--size-150) whitespace-normal wrap-anywhere md:max-w-(--size-320)">{ext.name}</td>
                      <td className="max-w-(--size-150) whitespace-normal wrap-anywhere md:max-w-(--size-320)">{ext.groupName || "Sin grupo"}</td>
                      <td>{ext.taxId || "—"}</td>
                      <td><Status active={ext.active}>{ext.active ? "Activa" : "Inactiva"}</Status></td>
                      {canManageExternals && (
                        <td>
                          <div className="table-actions">
                            <RowActionButton action="edit" onClick={() => setExternalDraft(ext)} />
                            <RowActionButton
                              action={ext.active ? "deactivate" : "activate"}
                              stateLabel={`Estado de ${ext.name}`}
                              onClick={() => requestStatus({ kind: "external", item: ext })}
                            />
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...externalsPage.pagination} />
            </>
          )
        ) : !groups.length ? (
          <EmptyState
            icon="users"
            title="Aún no hay grupos de descuento"
            text="Crea tu primer grupo y asocia personal o empresas externas."
            action={primaryAction}
          />
        ) : (
          <>
            <DataTable label="Grupos de descuento">
              <thead><tr>{groupColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
              <tbody>
                {groupsPage.rows.map((group) => (
                  <tr key={group.id}>
                    <td className="max-w-(--size-150) whitespace-normal wrap-anywhere md:max-w-(--size-320)">
                      {group.name}
                      {group.description && <small>{group.description}</small>}
                    </td>
                    <td className="table-amount">{group.percentage} %</td>
                    <td>{memberCounts.get(group.id) ?? 0}</td>
                    <td><Status active={group.active}>{group.active ? "Activo" : "Inactivo"}</Status></td>
                    <td>
                      <div className="table-actions">
                        <RowActionButton action="manage-beneficiaries" onClick={() => setGroupId(group.id)} />
                        {canManageGroups && (
                          <>
                            <RowActionButton action="edit" onClick={() => setDraft(group)} />
                            <RowActionButton
                              action={group.active ? "deactivate" : "activate"}
                              stateLabel={`Estado de ${group.name}`}
                              onClick={() => requestStatus({ kind: "group", item: group })}
                            />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...groupsPage.pagination} />
          </>
        )}
      </section>

      {draft && (
        <GroupEditor
          initial={draft}
          current={groups.find((group) => group.id === draft.id)}
          close={() => setDraft(null)}
          saved={refresh}
        />
      )}
      {groupId && workspace.data && (
        <GroupMembers
          groupId={groupId}
          workspace={workspace.data}
          close={() => setGroupId("")}
          saved={refresh}
        />
      )}
      {externalDraft && (
        <ExternalEditor
          initial={externalDraft}
          current={externals.find((external) => external.id === externalDraft.id)}
          close={() => setExternalDraft(null)}
          saved={() => {
            setExternalDraft(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={`${statusTarget?.item.active ? "Desactivar" : "Activar"} ${statusTarget?.kind === "group" ? "grupo de descuento" : "empresa externa"}`}
        subject={{ name: statusTarget?.item.name ?? "" }}
        description={statusTarget?.item.active
          ? "Dejará de estar disponible para nuevos descuentos. El historial se conserva."
          : "Volverá a estar disponible para descuentos con un grupo y una asociación activos."}
        tone={statusTarget?.item.active ? "danger" : "success"}
        confirmLabel={statusTarget?.item.active ? "Desactivar" : "Activar"}
        pending={changeStatus.isPending}
        onCancel={() => setStatusTarget(null)}
        onConfirm={() => changeStatus.mutate()}
      >
        {changeStatus.error && <InlineNotice tone="danger">{changeStatus.error.message}</InlineNotice>}
      </ConfirmDialog>
    </>
  );
}

function GroupEditor({
  initial,
  current,
  close,
  saved,
}: {
  initial: Partial<BenefitGroup>;
  current?: BenefitGroup;
  close: () => void;
  saved: () => void;
}) {
  const { notify } = useFeedback();
  const [key, setKey] = useState(newOperationKey);
  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<BenefitGroupDraft>({
    defaultValues: { name: initial.name ?? "", percentage: initial.percentage ?? "", description: initial.description ?? "" },
    resolver: benefitGroupResolver,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  const save = useMutation({
    retry: false,
    mutationFn: (values: BenefitGroupDraft) =>
      saveGroup(
        {
          ...values,
          percentage: values.percentage.trim().replace(",", "."),
          id: initial.id,
          active: current?.active ?? initial.active ?? true,
          version: current?.version ?? initial.version ?? "",
        },
        key,
      ),
    onSuccess: (group) => {
      notify({
        tone: "success",
        title: initial.id ? "Grupo actualizado" : "Grupo registrado",
        message: initial.id
          ? `Se guardaron los cambios de «${group.name}».`
          : `El grupo «${group.name}» quedó registrado correctamente.`,
      });
      saved();
    },
    onError: (error) => {
      if (isClientError(error)) setKey(newOperationKey());
    },
  });

  return (
    <Modal title={initial.id ? "Editar grupo" : "Nuevo grupo"} onClose={close} busy={save.isPending} dirty={isDirty}>
      <ModalForm onSubmit={handleSubmit((values) => { if (!save.isPending) save.mutate(values); })} noValidate inert={save.isPending}>
      <ModalBody>
        <div className="form-grid">
          {current && initial.version !== current.version && (
            <div className="span-2"><InlineNotice tone="warning">El grupo cambió. Revisa los datos antes de guardar; tus cambios se conservan.</InlineNotice></div>
          )}
          <FormField label="Nombre" error={errors.name?.message}>
            <Input
              {...register("name")}
              maxLength={180}
              placeholder="Ej. Personal"
            />
          </FormField>
          <FormField
            label="Porcentaje de descuento"
            error={errors.percentage?.message}
          >
            <MoneyInput symbol="%" position="after" {...register("percentage")} placeholder="0" maxLength={6} />
          </FormField>
          <FormField label="Descripción" optional className="span-2" error={errors.description?.message}>
            <Textarea
              {...register("description")}
              rows={2}
              maxLength={500}
            />
          </FormField>
          {save.error && <div className="span-2"><InlineNotice tone="danger">{save.error.message}</InlineNotice></div>}
        </div>
      </ModalBody>
      <ModalFooter>
        <ModalCancel />
        <Button
          type="submit"
          icon="check"
          disabled={save.isPending}
          loading={save.isPending}
        >
          Guardar
        </Button>
      </ModalFooter>
      </ModalForm>
    </Modal>
  );
}

function GroupMembers({
  groupId,
  workspace,
  close,
  saved,
}: {
  groupId: string;
  workspace: BenefitWorkspace;
  close: () => void;
  saved: () => void;
}) {
  const { can } = useSession();
  const [search, setSearch] = useState("");
  const [key, setKey] = useState(newOperationKey);
  const group = workspace.groups.find((g) => g.id === groupId);
  const groupMembers = workspace.members.filter((m) => m.groupId === groupId);
  const activeInGroup = new Set(
    groupMembers.filter((m) => m.active).map((m) => `${m.kind}:${m.subjectId}`),
  );
  const options = workspace.subjects.filter(
    (s) =>
      !activeInGroup.has(`${s.kind}:${s.subjectId}`) &&
      `${s.name} ${s.document}`.toLowerCase().includes(search.toLowerCase()),
  );

  const save = useMutation({
    retry: false,
    mutationFn: (input: Pick<BenefitMember, "kind" | "subjectId" | "groupId" | "active">) =>
      saveMember(input, key),
    onSuccess: () => {
      setSearch("");
      setKey(newOperationKey());
      saved();
    },
    onError: (error) => {
      if (isClientError(error)) setKey(newOperationKey());
    },
  });

  return (
    <Modal title={`Beneficiarios · ${group?.name ?? ""}`} size="md" onClose={close} busy={save.isPending}>
      <ModalBody>
        <div className="benefit-form">
          {!group?.active && (
            <InlineNotice tone="warning">
              Activa este grupo para asociar nuevos beneficiarios.
            </InlineNotice>
          )}
          {can("benefits.associate") && group?.active && (
            <div className="benefit-picker">
              <Input
                icon="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar personal o empresa para asociar…"
              />
              {search.trim() && (
                <div className="benefit-picker-list">
                  {!options.length ? (
                    <p className="form-help">Sin coincidencias disponibles.</p>
                  ) : (
                    options.slice(0, 5).map((s) => (
                      <button
                        type="button"
                        key={`${s.kind}:${s.subjectId}`}
                        className="benefit-picker-item"
                        disabled={save.isPending}
                        onClick={() =>
                          save.mutate({
                            kind: s.kind,
                            subjectId: s.subjectId,
                            groupId,
                            active: true,
                          })
                        }
                      >
                        <span>
                          <b>{s.name}</b>
                          <small>{s.kind === "staff" ? "Personal" : "Empresa externa"}</small>
                        </span>
                        <span className="benefit-pct-pill">+ Asociar</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {groupMembers.map((m) => (
            <article className="benefits-group" key={m.id}>
              <div className="benefits-group-copy">
                <strong>{m.name}</strong>
                <p>{m.kind === "staff" ? "Personal" : "Empresa externa"}</p>
              </div>
              <div className="benefits-actions">
                <Status active={m.active}>{m.active ? "Activo" : "Inactivo"}</Status>
                {can("benefits.associate") &&
                  (m.active ? (
                    <Button
                      action="cancel-record"
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({ kind: m.kind, subjectId: m.subjectId, groupId, active: false })
                      }
                    >
                      Quitar
                    </Button>
                  ) : (
                    <Button
                      kind="secondary"
                      disabled={save.isPending || !group?.active}
                      onClick={() =>
                        save.mutate({ kind: m.kind, subjectId: m.subjectId, groupId, active: true })
                      }
                    >
                      Reactivar
                    </Button>
                  ))}
              </div>
            </article>
          ))}
          {!groupMembers.length && (
            <EmptyState
              title="Sin beneficiarios"
              text="Usa el buscador de arriba para asociar personal o empresas."
            />
          )}
          {save.error && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
        </div>
      </ModalBody>
    </Modal>
  );
}

function ExternalEditor({
  initial,
  current,
  close,
  saved,
}: {
  initial: Partial<ExternalBeneficiary>;
  current?: ExternalBeneficiary;
  close: () => void;
  saved: () => void;
}) {
  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<ExternalBeneficiaryDraft>({
    defaultValues: { name: initial.name ?? "", taxId: initial.taxId ?? "", email: initial.email ?? "", phone: initial.phone ?? "" },
    resolver: externalBeneficiaryResolver,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const [key, setKey] = useState(newOperationKey);
  const save = useMutation({
    retry: false,
    mutationFn: (values: ExternalBeneficiaryDraft) =>
      initial.id
        ? updateExternal(
            initial.id,
            {
              ...values,
              active: current?.active ?? initial.active ?? true,
            },
            key,
          )
        : registerExternal(
            values,
            key,
          ),
    onSuccess: saved,
    onError: (error) => {
      if (isClientError(error)) setKey(newOperationKey());
    },
  });

  return (
    <Modal
      title={initial.id ? "Editar empresa externa" : "Nueva empresa externa"}
      onClose={close}
      busy={save.isPending}
      dirty={isDirty}
    >
      <ModalForm onSubmit={handleSubmit((values) => { if (!save.isPending) save.mutate(values); })} noValidate inert={save.isPending}>
      <ModalBody>
        <div className="form-grid">
          <FormField label="Nombre comercial" error={errors.name?.message}>
            <Input
              {...register("name")}
              maxLength={180}
              placeholder="Ej. Warigoo"
            />
          </FormField>
          <FormField label="RUC" optional error={errors.taxId?.message}>
            <Input
              {...register("taxId")}
              inputMode="numeric"
              maxLength={11}
            />
          </FormField>
            <FormField label="Teléfono" optional error={errors.phone?.message}>
              <Input
                type="tel"
                {...register("phone")}
              />
            </FormField>
            <FormField label="Correo" optional error={errors.email?.message}>
              <Input
                type="email"
                {...register("email")}
              />
            </FormField>
          {save.error && <div className="span-2"><InlineNotice tone="danger">{save.error.message}</InlineNotice></div>}
        </div>
      </ModalBody>
      <ModalFooter>
        <ModalCancel />
        <Button type="submit" icon="check" loading={save.isPending} disabled={save.isPending}>
          Guardar
        </Button>
      </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
