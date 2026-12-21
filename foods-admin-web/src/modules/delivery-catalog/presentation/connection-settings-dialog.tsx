"use client";

import {useState} from "react";
import {useSession} from "@/providers/session-context";
import {SettlementsDialog} from "./settlements-dialog";

import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {
  Button, ConfirmDialog, FormField, InlineNotice, Input,
  Modal, ModalBody, ModalCancel, ModalFooter, RowActionButton, Skeleton, Status, Tabs,
} from "@/design-system";
import {storeOrderCredential} from "../infrastructure/orders-api";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {deliveryCatalogKey, getDeliveryStockSummary, retryDeliveryStock, saveDeliveryConnection, storeOutboundCredential, testDeliveryConnection, type ConnectionVerification, type DeliveryConnection} from "../infrastructure/api";
import "./connection-settings-dialog.css";

const outcomes: Record<string, string> = {
  ok: "Contrato compatible",
  network: "No pudimos llegar a la API del proveedor.",
  http_rejected: "La API responde. Revisa el acceso o la operación de verificación.",
  invalid_response: "La respuesta no cumple el contrato de verificación.",
  connection_unconfirmed: "El proveedor no confirmó este local.",
  version_unsupported: "La versión del contrato no es compatible.",
  capability_missing: "Faltan operaciones obligatorias en el contrato declarado.",
};

export function DeliveryVerification({result}: {result?: ConnectionVerification}) {
  const {location} = useSession();
  if (!result) return <InlineNotice tone="info">Todavía no hay una prueba de conexión.</InlineNotice>;
  const tone = result.level === "declared" ? "info" : "danger";
  return <InlineNotice tone={tone}>
    {outcomes[result.code] ?? "Revisa el resultado de la prueba."}
    {result.contract && <> Versión {result.contract.version}.</>}
    <br/><time dateTime={result.checkedAt}>{formatRegionalDateTime(result.checkedAt,
      {country: location?.country, timeZone: location?.timezone}, {dateStyle: "medium", timeStyle: "short"})}</time>
  </InlineNotice>;
}

export function ConnectionSettingsDialog({
  connection, companyName, close,
}: {
  connection: DeliveryConnection;
  companyName: string;
  close: () => void;
}) {
  const client = useQueryClient();
  const {can, location} = useSession();
  const [tab, setTab] = useState<"general" | "credentials">("general");
  const [settlements, setSettlements] = useState(false);
  const [credentialDraft, setCredentialDraft] = useState<{basePath: string; token: string} | null>(null);
  const [verifiedDraftKey, setVerifiedDraftKey] = useState<string | null>(null);
  const basePath = credentialDraft?.basePath ?? connection.basePath ?? "";
  const token = credentialDraft?.token ?? "";
  const trimmedBasePath = basePath.trim();
  const trimmedToken = token.trim();
  const credentialDirty = credentialDraft !== null && (basePath !== (connection.basePath ?? "") || token.length > 0);
  const tokenValid = /^[!-~]{32,512}$/.test(trimmedToken);
  const credentialValid = Boolean(trimmedBasePath) && tokenValid;
  const canTestDraft = Boolean(trimmedBasePath) && (trimmedToken.length === 0 || tokenValid);
  const draftTestHint = !trimmedBasePath
    ? "Ingresa el path principal del proveedor para probar la conexión."
    : "El token debe tener entre 32 y 512 caracteres, sin espacios.";
  const stored = () => {void refreshQueriesAfterWrite(client, [deliveryCatalogKey]);};
  const test = useMutation({
    mutationFn: (draft?: {basePath?: string; token?: string}) => testDeliveryConnection(connection.id, draft),
    onSuccess: (result, draft) => {
      if (!draft) {
        return refreshQueriesAfterWrite(client, [deliveryCatalogKey]);
      }
      if (result.level === "declared" && draft.basePath && draft.token) {
        setVerifiedDraftKey(`${draft.basePath}\n${draft.token}`);
      } else {
        setVerifiedDraftKey(null);
      }
    },
  });
  const save = useMutation({
    mutationFn: (settings: {active?: boolean; stockEnabled?: boolean}) => saveDeliveryConnection(connection.id, settings),
    onSuccess: (_, settings) => {
      stored();
      if (settings.active !== undefined && !credentialDirty) close();
    },
  });
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [confirmTokenRotation, setConfirmTokenRotation] = useState(false);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const rotate = useMutation({
    mutationFn: ({basePath, token}: {basePath: string; token: string}) =>
      storeOutboundCredential(connection.id, {basePath, token}),
    gcTime: 0,
    onSuccess: async (_, input) => {
      const wasVerified = verifiedDraftKey === `${input.basePath}\n${input.token}`;
      test.reset();
      setVerifiedDraftKey(null);
      if (wasVerified) {
        try {
          await test.mutateAsync(undefined);
        } catch {
          await refreshQueriesAfterWrite(client, [deliveryCatalogKey]);
        }
      } else {
        await refreshQueriesAfterWrite(client, [deliveryCatalogKey]);
      }
      setCredentialDraft(null);
    },
  });
  const issueToken = useMutation({
    mutationFn: (value: string) => storeOrderCredential(connection.id, value),
    gcTime: 0,
    onSuccess: (_, value) => {
      setIssuedToken(value);
      setTokenCopied(false);
      setCopyError(false);
      stored();
    },
  });
  const fudiaTokenConfigured = connection.orderCredentialConfigured === true || issuedToken !== null;
  function generateFudiaToken() {
    setConfirmTokenRotation(false);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    issueToken.mutate(value);
  }
  async function copyFudiaToken() {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken);
      setTokenCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  }
  const active = connection.active !== false;
  const retry = useMutation({mutationFn: () => retryDeliveryStock(connection.id), onSuccess: stored});
  const busy = test.isPending || save.isPending || rotate.isPending || retry.isPending || issueToken.isPending;
  const savedVerification = (!credentialDirty ? test.data : undefined) ?? connection.verification;
  const credentialsVerification = credentialDirty ? test.data : savedVerification;
  const canSync = savedVerification?.contract?.operations.includes("inventory.availability") === true;
  const stock = useQuery({
    queryKey: [...deliveryCatalogKey, "stock", connection.id],
    queryFn: () => getDeliveryStockSummary(connection.id),
    enabled: connection.stockEnabled === true && tab === "general" && !settlements,
  });
  if (settlements) {
    return <SettlementsDialog connectionId={connection.id} companyName={companyName} canConfirm={can("cash.manage")} close={() => setSettlements(false)}/>;
  }
  const savingStock = save.isPending && save.variables?.stockEnabled !== undefined;
  const savingIntegration = save.isPending && save.variables?.active !== undefined;
  const showStock = canSync || connection.stockEnabled;
  const formatDate = (value: string) => formatRegionalDateTime(
    value,
    {country: location?.country, timeZone: location?.timezone},
    {dateStyle: "medium", timeStyle: "short"},
  );
  const connectionSummary = !savedVerification
    ? "Sin probar"
    : savedVerification.level === "declared"
      ? savedVerification.contract ? `Compatible (v${savedVerification.contract.version})` : "Compatible"
      : "Requiere revisión";

  return <><Modal
    title="Integración de delivery"
    size="md"
    className="delivery-settings-modal"
    onClose={close}
    busy={busy}
    dirty={credentialDirty}
  >
    <div className="delivery-settings-tabs">
      <Tabs
        label="Secciones de la integración"
        value={tab}
        onChange={setTab}
        items={[
          {value: "general", label: "General", icon: "link"},
          {value: "credentials", label: "Credenciales", icon: "key"},
        ]}
      />
    </div>
    <ModalBody className="delivery-settings-body">
      {tab === "general" ? (
        <div className="delivery-settings-content">
          <section className="delivery-settings-hero" aria-label="Integración">
            <div className="delivery-settings-identity-head">
              <h3>{companyName}</h3>
              <Status active={active}>{active ? "Activa" : "Pausada"}</Status>
            </div>
            {(can("cash.read") || can("cash.manage")) && <Button
              icon="receipt"
              kind="secondary"
              onClick={() => setSettlements(true)}
              disabled={busy}
            >
              Liquidaciones
            </Button>}
          </section>

          <section className="delivery-settings-section" aria-label="Conexión">
            <dl className="delivery-settings-facts is-two">
              <div>
                <dt>Conexión</dt>
                <dd>{connectionSummary}</dd>
              </div>
              <div>
                <dt>Última prueba</dt>
                <dd>{savedVerification ? <time dateTime={savedVerification.checkedAt}>{formatDate(savedVerification.checkedAt)}</time> : "—"}</dd>
              </div>
            </dl>
          </section>

          {showStock && <section className="delivery-settings-section" aria-labelledby="delivery-stock-title">
            <div className="delivery-settings-row">
              <div className="delivery-settings-section-title">
                <h3 id="delivery-stock-title" className="modal-section-title">Sincronización de stock</h3>
                <Status active={connection.stockEnabled === true}>{connection.stockEnabled ? "Activa" : "Inactiva"}</Status>
              </div>
              <RowActionButton
                action={connection.stockEnabled ? "deactivate" : "activate"}
                label={connection.stockEnabled ? "Desactivar sincronización de stock" : "Activar sincronización de stock"}
                stateLabel="Sincronización automática de stock"
                disabled={busy}
                aria-busy={savingStock || undefined}
                onClick={() => save.mutate({stockEnabled: !connection.stockEnabled})}
              />
            </div>

            {connection.stockEnabled ? (
              stock.isError ? (
                <InlineNotice tone="danger" title="No pudimos consultar el stock">{stock.error.message}</InlineNotice>
              ) : (
                <dl className="delivery-settings-facts" role={stock.isPending ? "status" : undefined} aria-label={stock.isPending ? "Cargando sincronización de stock" : "Estado de sincronización de stock"} aria-busy={stock.isPending || undefined}>
                  <div>
                    <dt>Pendientes</dt>
                    <dd className={!stock.isPending && stock.data.pending > 0 ? "is-warning" : undefined}>
                      {stock.isPending ? <Skeleton width="var(--size-24)" height="var(--size-14)"/> : stock.data.pending}
                    </dd>
                  </div>
                  <div>
                    <dt>Con error</dt>
                    <dd className={!stock.isPending && stock.data.failed > 0 ? "is-danger" : undefined}>
                      {stock.isPending ? <Skeleton width="var(--size-24)" height="var(--size-14)"/> : stock.data.failed}
                    </dd>
                  </div>
                  <div>
                    <dt>Última confirmación</dt>
                    <dd>
                      {stock.isPending
                        ? <Skeleton width="var(--size-140)" height="var(--size-14)"/>
                        : stock.data.confirmedAt
                          ? <time dateTime={stock.data.confirmedAt}>{formatDate(stock.data.confirmedAt)}</time>
                          : "Sin confirmaciones"}
                    </dd>
                  </div>
                </dl>
              )
            ) : (
              <p className="delivery-settings-meta">La disponibilidad no se envía automáticamente al proveedor.</p>
            )}
            {retry.isSuccess && <InlineNotice tone="success">Se solicitó sincronizar el stock vigente.</InlineNotice>}
            {retry.error && <InlineNotice tone="danger">{retry.error.message}</InlineNotice>}
            {save.error && save.variables?.stockEnabled !== undefined && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
            {connection.stockEnabled && active && canSync && <div className="delivery-settings-tools">
              <Button
                icon="refresh"
                kind="secondary"
                disabled={busy}
                loading={retry.isPending}
                onClick={() => retry.mutate()}
              >
                {retry.isPending ? "Sincronizando…" : "Sincronizar stock"}
              </Button>
            </div>}
          </section>}

          {save.error && save.variables?.active !== undefined && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
        </div>
      ) : (
        <div className="delivery-settings-credentials">
          <FormField label="Path principal del proveedor" icon="link">
            <Input type="url" autoComplete="off" spellCheck={false} maxLength={2048}
              placeholder="https://proveedor.com/api" value={basePath} disabled={busy}
              onChange={(event) => {
                rotate.reset();
                test.reset();
                setVerifiedDraftKey(null);
                setCredentialDraft({basePath: event.target.value, token});
              }}/>
          </FormField>
          <FormField label="Token del proveedor" icon="key" help="Usa el token que entrega el proveedor para acceder a su API (mínimo 32 caracteres, sin espacios).">
            <Input type="password" autoComplete="new-password" minLength={32} maxLength={512}
              placeholder={connection.outboundConfigured ? "Token configurado" : "Ingresa el token"}
              value={token} disabled={busy}
              onChange={(event) => {
                rotate.reset();
                test.reset();
                setVerifiedDraftKey(null);
                setCredentialDraft({basePath, token: event.target.value});
              }}/>
          </FormField>
          {rotate.isSuccess && <InlineNotice tone="success">Configuración del proveedor actualizada.</InlineNotice>}
          {rotate.error && <InlineNotice tone="danger">{rotate.error.message}</InlineNotice>}
          <div className="delivery-settings-tools">
            <Button
              icon="refresh"
              kind="secondary"
              onClick={() => credentialDirty
                ? test.mutate({basePath: trimmedBasePath, ...(trimmedToken ? {token: trimmedToken} : {})})
                : test.mutate(undefined)}
              disabled={busy || (credentialDirty && !canTestDraft)}
              loading={test.isPending}
            >
              {test.isPending ? "Probando…" : "Probar conexión"}
            </Button>
            {credentialDirty && !canTestDraft && <p className="delivery-settings-meta">{draftTestHint}</p>}
          </div>
          {test.error
            ? <InlineNotice tone="danger">{test.error.message}</InlineNotice>
            : (!credentialDirty || test.data)
              ? <DeliveryVerification result={credentialsVerification}/>
              : null}
          <section className="delivery-settings-section" aria-labelledby="delivery-fudia-token-title">
            <div className="delivery-settings-row">
              <div className="delivery-settings-section-title">
                <h3 id="delivery-fudia-token-title" className="modal-section-title">Token de Fudia</h3>
                <Status tone={fudiaTokenConfigured ? "green" : "orange"}>{fudiaTokenConfigured ? "Configurado" : "Pendiente"}</Status>
              </div>
              <Button kind="secondary" icon="key" disabled={busy} loading={issueToken.isPending}
                onClick={() => fudiaTokenConfigured ? setConfirmTokenRotation(true) : generateFudiaToken()}>
                {issueToken.isPending ? "Generando…" : fudiaTokenConfigured ? "Regenerar token" : "Generar token"}
              </Button>
            </div>
            <p className="delivery-settings-meta">Entrega este token al proveedor para que acceda a las APIs de Fudia.</p>
            {issueToken.error && <InlineNotice tone="danger">{issueToken.error.message}</InlineNotice>}
            {issuedToken && <>
              <div className="delivery-fudia-token-copy">
                <Input readOnly aria-label="Token de Fudia generado" value={issuedToken}
                  autoComplete="off" spellCheck={false}/>
                <Button kind="secondary" onClick={() => void copyFudiaToken()} disabled={busy}>
                  {tokenCopied ? "Copiado" : "Copiar token"}
                </Button>
              </div>
              <p className="delivery-settings-meta" role="status">
                {copyError ? "Selecciona el token y cópialo manualmente." : "Cópialo antes de cerrar. Solo se muestra al generarlo."}
              </p>
            </>}
          </section>
        </div>
      )}
    </ModalBody>
    <ModalFooter>
      <ModalCancel label="Cerrar"/>
      {tab === "credentials" ? <Button
        type="button"
        icon="save"
        disabled={busy || !credentialValid}
        loading={rotate.isPending}
        onClick={() => rotate.mutate({basePath: trimmedBasePath, token: trimmedToken})}
      >
        {rotate.isPending ? "Guardando…" : "Guardar"}
      </Button> : <Button
        type="button"
        kind={active ? "danger-outline" : "primary"}
        icon="power"
        onClick={() => save.mutate({active: !active})}
        disabled={busy}
        loading={savingIntegration}
      >
        {savingIntegration ? "Actualizando…" : active ? "Pausar integración" : "Activar integración"}
      </Button>}
    </ModalFooter>
  </Modal>
  <ConfirmDialog open={confirmTokenRotation} title="¿Regenerar el token de Fudia?"
    description="El token anterior dejará de funcionar. Entrega el nuevo token al proveedor para mantener el acceso a las APIs."
    confirmLabel="Regenerar token" tone="warning" onCancel={() => setConfirmTokenRotation(false)}
    onConfirm={generateFudiaToken}/>
  </>;
}
