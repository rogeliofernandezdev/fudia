"use client";
import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import SearchSelect, { createFilter } from "react-select";
import {
  Button,
  EmptyState,
  ErrorState,
  FormField,
  FormSection,
  Icon,
  InlineNotice,
  Input,
  Modal,
  ModalBody,
  ModalCancel,
  ModalFooter,
  ModalForm,
  NumberStepper,
  Select,
  Skeleton,
  SummaryTiles,
  Tabs,
} from "@/design-system";
import { createLookupSelectStyles } from "@/design-system/search-select-styles";
import { useMoney, useSession } from "@/providers";
import type { POSOrderDetail } from "@/modules/operations/pos";
import { newOperationKey } from "@/shared/api/idempotency";
import { cacheConfirmedQuery, refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import { getBenefits, previewBenefit, voidBenefit } from "../infrastructure/benefits-api";
import type { BenefitDraft, BenefitInput, BenefitMember } from "../domain/types";
import "./benefits.css";

const beneficiarySelectStyles = createLookupSelectStyles<BenefitMember>();
const filterBeneficiaries = createFilter<BenefitMember>({
  ignoreAccents: true,
  ignoreCase: true,
  trim: true,
  stringify: (option) => option.label,
});

function isClientError(error: unknown) {
  return Boolean(
    error &&
      typeof error === "object" &&
      "status" in error &&
      Number((error as { status?: unknown }).status) >= 400 &&
      Number((error as { status?: unknown }).status) < 500,
  );
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function BenefitDialog({
  data,
  draft,
  close,
  onDraftChange,
  onVoided,
}: {
  data: POSOrderDetail;
  draft?: BenefitDraft;
  close: () => void;
  onDraftChange: (draft: BenefitDraft | undefined) => void;
  onVoided: (data: POSOrderDetail) => void;
}) {
  const { can, cashCollection } = useSession();
  const temporaryCollector = cashCollection && !can("cash.manage");
  const money = useMoney();
  const qc = useQueryClient();
  const beneficiaryInputId = useId();
  const workspace = useQuery({
    queryKey: ["benefits"],
    queryFn: ({ signal }) => getBenefits(signal),
    meta: { live: ["catalog", "attendance", "purchases", "access"] },
  });

  const [tab, setTab] = useState<"discount" | "courtesy" | "applied">(draft?.input.kind ?? "discount");
  const [kind, setKind] = useState<"staff" | "supplier">(draft?.memberKind ?? "staff");
  const [memberId, setMember] = useState(draft?.input.memberId ?? "");
  const [all, setAll] = useState(draft?.input.all ?? true);
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries((draft?.input.items ?? []).map((item) => [item.orderItemId, Number(item.qty)])),
  );
  const [reason, setReason] = useState(draft?.input.reasonId ?? "");
  const [notes, setNotes] = useState(draft?.input.notes ?? "");
  const [verified, setVerified] = useState(draft?.input.credentialVerified ?? false);
  const [supervisorEmail, setSupervisorEmail] = useState(draft?.input.supervisor?.email ?? "");
  const [supervisorPassword, setSupervisorPassword] = useState(draft?.input.supervisor?.password ?? "");

  const [openedVersion] = useState(data.order.version);

  const [voidTarget, setVoidTarget] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [voidKey, setVoidKey] = useState(newOperationKey);

  const activeGroups = new Set(workspace.data?.groups.filter((group) => group.active).map((group) => group.id));
  const members = workspace.data?.members.filter(
    (member) => member.active && member.kind === kind && activeGroups.has(member.groupId),
  ) ?? [];
  const selected = members.find((member) => member.id === memberId);
  const groupVersion =
    selected?.groupVersion ||
    workspace.data?.groups.find((g) => g.id === selected?.groupId)?.version;

  const effectiveAll = tab === "discount" ? true : all;
  const baseInput: BenefitInput = {
    groupVersion,
    kind: tab === "courtesy" ? "courtesy" : "discount",
    memberId,
    version: data.order.version ?? "",
    all: effectiveAll,
    items: effectiveAll
      ? []
      : Object.entries(quantities)
          .filter(([, qty]) => qty > 0)
          .map(([orderItemId, qty]) => ({ orderItemId, qty: String(qty) })),
    reasonId: reason,
    notes,
    credentialVerified: verified,
  };

  const existing = data.benefits ?? [];
  const activeCount = existing.filter((b) => !b.voided).length;
  const used = (id: string) =>
    existing
      .filter((b) => !b.voided)
      .flatMap((b) => b.lines)
      .filter((line) => line.orderItemId === id)
      .reduce((n, line) => n + Number(line.qty), 0);

  const itemAvailability = (data.order.items ?? []).map((item) => ({
    item,
    available: Math.max(0, Number(item.qty) - used(item.id)),
  }));
  const hasSelectedItems = Object.values(quantities).some((qty) => qty > 0);

  const quantityIssue = (() => {
    if (effectiveAll) {
      return itemAvailability.some((row) => row.available > 0)
        ? ""
        : "No quedan unidades disponibles.";
    }
    if (Object.entries(quantities).some(([id, qty]) =>
      qty > 0 && qty > (itemAvailability.find(({ item }) => item.id === id)?.available ?? 0),
    )) {
      return "La cantidad seleccionada supera las unidades disponibles. Revisa la selección.";
    }
    return "";
  })();

  const effectivePercent = tab === "courtesy" ? 100 : Number(selected?.percentage ?? 0) || 0;
  const estimatedBase = itemAvailability.reduce((sum, { item, available }) => {
    const qty = effectiveAll ? available : Math.min(available, Math.max(0, quantities[item.id] ?? 0));
    return sum + qty * (Number(item.unitPrice) || 0);
  }, 0);
  const estimatedAmount = round2((estimatedBase * effectivePercent) / 100);
  const currentTotal = Number(data.order.total ?? 0) || 0;
  const estimatedTotal = Math.max(0, round2(currentTotal - estimatedAmount));

  function confirmed(next: POSOrderDetail) {
    cacheConfirmedQuery(qc, ["pos-order", data.order.id], `/api/admin/pos/orders/${data.order.id}`, next);
    void refreshQueriesAfterWrite(
      qc,
      [["pos-orders"], ["orders"], ["order"], ["sales"], ["sale-detail"], ["salon-floor"], ["dashboard"], ["benefit-report"], ["expenses"], ["expense-categories"], ["cash-report"], ["report"]],
      [["pos-order", data.order.id]],
    );
    onVoided(next);
    close();
  }

  const preview = useMutation({
    retry: false,
    mutationFn: ({ input }: { input: BenefitInput; memberKind: BenefitMember["kind"] }) => previewBenefit(data.order.id, input),
    onSuccess: (result, { input, memberKind }) => {
      onDraftChange({ input: { ...input, version: result.version, expectedTotal: result.total }, preview: result, memberKind });
      close();
    },
  });

  const annul = useMutation({
    retry: false,
    mutationFn: () => voidBenefit(data.order.id, voidTarget, data.order.version ?? "", voidReason, voidKey),
    onSuccess: confirmed,
    onError: (error) => {
      if (isClientError(error)) setVoidKey(newOperationKey());
    },
  });

  function clearErrors() {
    if (preview.error) preview.reset();
  }

  const allowed =
    tab === "courtesy"
      ? can("benefits.courtesy") || temporaryCollector
      : can("benefits.discount") || temporaryCollector;
  const eligible = Number(data.paidAmount) === 0 && !data.order.completedAt && !data.fiscalDocument;
  const needsSupervisor =
    !can("benefits.authorize") &&
    (tab === "courtesy" || Number(selected?.percentage ?? 0) === 100);
  const supervisorReady =
    !needsSupervisor || (supervisorEmail.trim().length > 3 && supervisorPassword.length > 0);
  const canApply =
    eligible &&
    allowed &&
    Boolean(workspace.data) &&
    !quantityIssue &&
    (effectiveAll || hasSelectedItems) &&
    supervisorReady &&
    (tab === "discount" ? Boolean(selected) && (kind !== "supplier" || verified) : Boolean(reason));

  function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (preview.isPending || annul.isPending) return;
    if (tab === "applied") {
      if (voidTarget && voidReason.trim().length >= 4) annul.mutate();
      return;
    }
    if (!canApply) return;
    const input: BenefitInput = needsSupervisor
      ? { ...baseInput, supervisor: { email: supervisorEmail.trim(), password: supervisorPassword } }
      : baseInput;
    preview.mutate({ input, memberKind: kind });
  }

  const busy = preview.isPending || annul.isPending;

  const tabItems = [
    { value: "discount", label: "Descuentos", icon: "percent" as const },
    { value: "courtesy", label: "Cortesía", icon: "star" as const },
    ...(existing.length > 0
      ? [{ value: "applied", label: "Aplicados", icon: "check" as const, count: activeCount }]
      : []),
  ];

  return (
    <Modal title="Beneficios" size="md" onClose={close} busy={busy} className="benefits-modal">
      <ModalForm onSubmit={submit} noValidate>
        <div className="benefit-modal-tabs">
          <Tabs
            label="Tipos de beneficio"
            value={tab}
            onChange={(next) => {
              setTab(next as "discount" | "courtesy" | "applied");
              setVoidTarget("");
              clearErrors();
            }}
            items={tabItems}
          />
        </div>
        <ModalBody className="benefit-modal-body">
          {openedVersion !== data.order.version && (
            <InlineNotice tone="warning">
              El pedido cambió. Revisa el importe antes de confirmar.
            </InlineNotice>
          )}

          {workspace.isPending ? (
            <Skeleton className="benefits-loading" />
          ) : workspace.isError ? (
            <ErrorState
              title="No pudimos cargar los beneficios"
              text={workspace.error.message}
              onRetry={() => void workspace.refetch()}
            />
          ) : tab === "applied" ? (
            <>
              {existing.map((b) => (
                <article className="benefit-applied" key={b.id}>
                  <div className="benefit-applied-head">
                    <strong>
                      {b.kind === "courtesy" ? "Cortesía" : `${b.groupName} · ${b.percentage} %`}
                    </strong>
                    <strong>−{money(Number(b.amount))}</strong>
                  </div>
                  <p>
                    {b.beneficiaryName || b.reason} · {b.createdBy}
                    {b.authorizedBy && b.authorizedBy !== b.createdBy ? ` · Autorizó: ${b.authorizedBy}` : ""}
                    {b.voided ? ` · Anulado: ${b.voidReason}` : ""}
                  </p>
                  {!b.voided && eligible && can("benefits.void") && (
                    <Button
                      type="button"
                      kind="secondary"
                      onClick={() => {
                        setVoidTarget(b.id);
                        setVoidReason("");
                        setVoidKey(newOperationKey());
                      }}
                    >
                      Anular
                    </Button>
                  )}
                </article>
              ))}
              {voidTarget && (
                <FormField label="Motivo de anulación">
                  <Input
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    maxLength={500}
                    placeholder="Indica el motivo (mínimo 4 caracteres)"
                  />
                </FormField>
              )}
            </>
          ) : (
            <>
              {!eligible && (
                <InlineNotice tone="warning">
                  Esta cuenta ya tiene cobros, comprobante o está cerrada.
                </InlineNotice>
              )}
              {!allowed && (
                <InlineNotice tone="warning">Tu rol no tiene permiso para aplicar este beneficio.</InlineNotice>
              )}

              {tab === "discount" ? (
                <>
                  <div className="form-grid">
                    <FormField label="Tipo de beneficiario">
                      <Select
                        value={kind}
                        onChange={(e) => {
                          setKind(e.target.value as "staff" | "supplier");
                          setMember("");
                          setVerified(false);
                          clearErrors();
                        }}
                      >
                        <option value="staff">Personal</option>
                        <option value="supplier">Empresa externa</option>
                      </Select>
                    </FormField>
                    <FormField label="Beneficiario" as="div"
                      help={kind === "supplier" && members.length === 0
                        ? can("benefits.associate")
                          ? "Asocia la empresa en Configuración › Beneficios › Grupos › Beneficiarios."
                          : "Solicita al administrador que asocie la empresa a un grupo de descuento activo."
                        : undefined}>
                      <SearchSelect<BenefitMember, false>
                        inputId={beneficiaryInputId}
                        instanceId={beneficiaryInputId}
                        aria-label="Beneficiario"
                        options={members}
                        value={selected ?? null}
                        getOptionLabel={(member) => member.name}
                        getOptionValue={(member) => member.id}
                        formatOptionLabel={(member, { context }) => context === "menu"
                          ? `${member.name} · ${member.groupName}`
                          : member.name}
                        onChange={(member) => {
                          setMember(member?.id ?? "");
                          setVerified(false);
                          clearErrors();
                        }}
                        filterOption={filterBeneficiaries}
                        isSearchable
                        isClearable
                        isDisabled={busy}
                        placeholder="Buscar por nombre…"
                        noOptionsMessage={({ inputValue }) => inputValue.trim()
                          ? "No hay coincidencias"
                          : kind === "supplier"
                            ? "No hay empresas con descuento activo"
                            : "No hay personal con descuento activo"}
                        styles={beneficiarySelectStyles}
                        className="react-select-container"
                        classNamePrefix="rs"
                        classNames={{ option: () => "min-h-(--size-44)" }}
                        menuPortalTarget={typeof document === "undefined" ? undefined : document.body}
                        menuPosition="fixed"
                        menuPlacement="auto"
                      />
                    </FormField>
                  </div>

                  {selected && kind === "supplier" && (
                    <label className="switch-row">
                      <input
                        type="checkbox"
                        checked={verified}
                        onChange={(e) => {
                          setVerified(e.target.checked);
                          clearErrors();
                        }}
                      />
                      <span />
                      <b>
                        Revisé la credencial de la empresa externa
                        <small>Confirmación manual requerida para {selected.name}.</small>
                      </b>
                    </label>
                  )}

                  <FormField label="Motivo" optional>
                    <Input
                      value={notes}
                      onChange={(e) => {
                        setNotes(e.target.value);
                        clearErrors();
                      }}
                      maxLength={500}
                      placeholder="Detalle del descuento"
                    />
                  </FormField>
                </>
              ) : (
                <>
                  <div className="form-grid">
                    <FormField label="Motivo de cortesía">
                      <Select
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                          clearErrors();
                        }}
                      >
                        <option value="">Seleccionar motivo</option>
                        {workspace.data.reasons.map((r) => (
                          <option value={r.id} key={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    <FormField label="Aplicar a">
                      <Select
                        value={all ? "all" : "items"}
                        onChange={(e) => {
                          setAll(e.target.value === "all");
                          clearErrors();
                        }}
                      >
                        <option value="all">Todo el pedido</option>
                        <option value="items">Productos específicos</option>
                      </Select>
                    </FormField>
                  </div>

                  {!all && (
                    <fieldset className="benefit-lines" disabled={busy}>
                      <legend className="sr-only">Productos en cortesía</legend>
                      {itemAvailability.length === 0 && (
                        <EmptyState title="No hay productos" text="Este pedido no tiene productos para aplicar una cortesía." />
                      )}
                      {itemAvailability.map(({ item, available }) => {
                        const qty = quantities[item.id] ?? 0;
                        const selected = qty > 0;
                        const setQuantity = (next: number) => {
                          setQuantities((current) => ({ ...current, [item.id]: next }));
                          clearErrors();
                        };
                        return (
                          <div className="benefit-line" data-selected={selected} key={item.id}>
                            <label className="benefit-line-select">
                              <span className="benefit-line-checkbox">
                                <input
                                  type="checkbox"
                                  aria-label={`Seleccionar ${item.name}`}
                                  checked={selected}
                                  disabled={!available && !selected}
                                  onChange={(e) => setQuantity(e.target.checked ? Math.min(1, available) : 0)}
                                />
                                <span className="benefit-line-mark" aria-hidden="true"><Icon name="check" size={14} /></span>
                              </span>
                              <span className="benefit-line-copy">
                                <strong>{item.name}</strong>
                                <span className="benefit-line-meta">
                                  <small>{money(Number(item.unitPrice))} c/u</small>
                                  <span className="benefit-line-ordered">Pedidos: {Number(item.qty)}</span>
                                </span>
                                {available < Number(item.qty) && <small>Disponibles para cortesía: {available}</small>}
                              </span>
                            </label>
                            <div className="benefit-line-quantity">
                              <NumberStepper
                                appearance="soft"
                                label={`Cantidad en cortesía de ${item.name}`}
                                value={qty}
                                min={0}
                                max={available}
                                disabled={!available && !selected}
                                onChange={setQuantity}
                              />
                            </div>
                          </div>
                        );
                      })}
                      {quantityIssue && itemAvailability.length > 0 && (
                        <p className="field-error" role="alert">{quantityIssue}</p>
                      )}
                    </fieldset>
                  )}

                  <FormField label="Motivo" optional>
                    <Input
                      value={notes}
                      onChange={(e) => {
                        setNotes(e.target.value);
                        clearErrors();
                      }}
                      maxLength={500}
                      placeholder="Detalle del descuento"
                    />
                  </FormField>
                </>
              )}

              {needsSupervisor && (
                <FormSection icon="lock" title="Autorización de supervisor" tone="warning">
                  <FormField label="Correo del supervisor">
                    <Input
                      type="email"
                      autoComplete="off"
                      value={supervisorEmail}
                      onChange={(e) => setSupervisorEmail(e.target.value)}
                      placeholder="supervisor@restaurante.com"
                    />
                  </FormField>
                  <FormField label="Contraseña del supervisor">
                    <Input
                      type="password"
                      autoComplete="new-password"
                      value={supervisorPassword}
                      onChange={(e) => setSupervisorPassword(e.target.value)}
                    />
                  </FormField>
                </FormSection>
              )}

              <div className="modal-section-rule" />

              <SummaryTiles
                label="Resumen del beneficio"
                items={[
                  {
                    key: "benefit",
                    label:
                      tab === "courtesy"
                        ? "Cortesía (100 %)"
                        : `Descuento (${effectivePercent} %)`,
                    value: `−${money(estimatedAmount)}`,
                    icon: tab === "courtesy" ? "star" : "percent",
                    tone: "primary",
                  },
                  {
                    key: "total",
                    label: "Total por cobrar",
                    value: money(estimatedTotal),
                    icon: "cash",
                    tone: "brand",
                  },
                ]}
              />
            </>
          )}

          {(preview.error || annul.error) && (
            <InlineNotice tone="danger">{(preview.error ?? annul.error)?.message}</InlineNotice>
          )}
        </ModalBody>

        {(tab !== "applied" || voidTarget) && (
          <ModalFooter>
            <ModalCancel />
            {draft && tab !== "applied" && (
              <Button kind="secondary" disabled={busy} onClick={() => { onDraftChange(undefined); close(); }}>
                Quitar beneficio
              </Button>
            )}
            {voidTarget ? (
              <Button
                type="submit"
                action="cancel-record"
                disabled={busy || voidReason.trim().length < 4}
                loading={annul.isPending}
              >
                Confirmar anulación
              </Button>
            ) : (
              <Button type="submit" disabled={busy || !canApply} loading={preview.isPending}>
                {preview.isPending ? "Validando…" : "Aplicar"}
              </Button>
            )}
          </ModalFooter>
        )}
      </ModalForm>
    </Modal>
  );
}
