"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button, FormField, InlineNotice, Input, Modal, ModalBody, ModalCancel, ModalFooter, ModalForm, MoneyInput, Select, Status,
} from "@/design-system";
import { useFeedback } from "@/providers/feedback-provider";
import { refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import { canUpdateConnectionPrice, formatCanonicalPrice, priceToCents, validateDeliveryPrice } from "../domain/pricing";
import {
  connectDeliveryProvider, deliveryCandidatesKey, deliveryCatalogKey, publishDeliveryProduct, updateDeliveryPublicationPrice,
  type DeliveryConnection, type DeliveryProvider, type DeliveryPublication,
} from "../infrastructure/api";

const labels = {
  pending: { text: "Pendiente de confirmación", tone: "orange" },
  registered: { text: "Registrado", tone: "blue" },
  published: { text: "Publicado", tone: "green" },
  failed: { text: "Falló el envío", tone: "red" },
} as const;

export function DeliveryPublicationStatus({ status }: { status: DeliveryPublication["status"] }) {
  const { text, tone } = labels[status];
  return <Status tone={tone}>{text}</Status>;
}

export function DeliveryPublicationSummary({ statuses }: { statuses: (DeliveryPublication["status"] | undefined)[] }) {
  if (statuses.length === 1 && statuses[0]) return <DeliveryPublicationStatus status={statuses[0]} />;
  if (statuses.every((status) => !status)) return <Status tone="gray">Sin publicar</Status>;

  const published = statuses.filter((status) => status === "published").length;
  const failed = statuses.filter((status) => status === "failed").length;
  const pending = statuses.filter((status) => status === "pending").length;
  const registered = statuses.filter((status) => status === "registered").length;
  const tone = failed ? labels.failed.tone : pending ? labels.pending.tone : registered ? labels.registered.tone : published === statuses.length ? labels.published.tone : "gray";
  const text = [`${published} de ${statuses.length} publicados`];
  if (failed) text.push(`${failed} ${failed === 1 ? "error" : "errores"}`);
  if (pending) text.push(`${pending} ${pending === 1 ? "pendiente" : "pendientes"}`);
  if (registered) text.push(`${registered} ${registered === 1 ? "registrado" : "registrados"}`);
  return <Status tone={tone}>{text.join(" · ")}</Status>;
}

const unavailableMessages = {
  checking: "Consultando los proveedores disponibles.",
  disabled: "Pide a un administrador de Fudia que habilite el proveedor de delivery.",
  error: "No pudimos consultar los proveedores disponibles.",
  linked: "Todos los proveedores habilitados ya están conectados a este local."
} as const;

export function ConnectDeliveryDialog({
  company, locationName, availability, providers, close,
}: {
  company: { id: string; name: string };
  locationName: string;
  availability: "available" | keyof typeof unavailableMessages;
  providers: DeliveryProvider[];
  close: () => void;
}) {
  const [providerCode, setProviderCode] = useState("");
  const provider = providers.length === 1 ? providers[0] : providers.find(({ code }) => code === providerCode);
  const available = availability === "available";
  const [code, setCode] = useState("");
  const [pathDraft, setPathDraft] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const basePath = pathDraft ?? provider?.basePath ?? "";
  const trimmedToken = token.trim();
  const customCredentials = trimmedToken.length > 0 || basePath !== (provider?.basePath ?? "");
  const credentialsValid = !customCredentials || (basePath.trim().length > 0 && /^[!-~]{32,512}$/.test(trimmedToken));
  const client = useQueryClient();
  const { notify } = useFeedback();
  const connect = useMutation({
    mutationFn: (provider: string) => connectDeliveryProvider(company.id, provider, code.trim(),
      customCredentials ? {basePath: basePath.trim(), token: trimmedToken} : undefined),
    gcTime: 0,
    onSuccess: (result) => {
      notify({ tone: "success", title: "Delivery conectado", message: `Negocio vinculado: ${result.businessName}` });
      void refreshQueriesAfterWrite(client, [deliveryCatalogKey]);
      close();
    },
  });

  return <Modal title="Conectar delivery" size="sm" onClose={close} busy={connect.isPending}>
    <ModalForm onSubmit={(event) => {
      event.preventDefault();
      if (available && provider && code.trim() && credentialsValid && !connect.isPending) connect.mutate(provider.code);
    }}>
      <ModalBody>
        <p><strong>{company.name}</strong> · {locationName}</p>
        {available && <FormField label="Proveedor de delivery">
          <Select value={provider?.code ?? ""} required disabled={connect.isPending}
            onChange={(event) => { setProviderCode(event.target.value); setCode(""); setPathDraft(null); setToken(""); connect.reset(); }}>
            {providers.length > 1 && <option value="">Selecciona un proveedor</option>}
            {providers.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </Select>
        </FormField>}
        <FormField label="Código de vinculación" help="Usa el código generado por el proveedor para este local.">
          <Input type="password" autoComplete="off" spellCheck={false} required value={code}
            onChange={(event) => setCode(event.target.value)} disabled={!available || !provider || connect.isPending} />
        </FormField>
        {available && provider && <>
          <FormField label="Path principal del proveedor" icon="link">
            <Input type="url" autoComplete="off" spellCheck={false} maxLength={2048} value={basePath}
              onChange={(event) => setPathDraft(event.target.value)} disabled={connect.isPending}/>
          </FormField>
          <FormField label="Token del proveedor" icon="key" optional help="Si el proveedor generó un token para este comercio, úsalo para vincular el local.">
            <Input type="password" autoComplete="new-password" maxLength={512} value={token}
              onChange={(event) => setToken(event.target.value)} disabled={connect.isPending}/>
          </FormField>
        </>}
        {!available && <InlineNotice tone={availability === "error" ? "danger" : "info"}>
          {unavailableMessages[availability]}
        </InlineNotice>}
        {connect.error && <InlineNotice tone="danger">{connect.error.message}</InlineNotice>}
      </ModalBody>
      <ModalFooter>
        <ModalCancel />
        <Button type="submit" icon="link" disabled={!available || !provider || !code.trim() || !credentialsValid} loading={connect.isPending}>
          {connect.isPending ? "Conectando" : "Conectar"}
        </Button>
      </ModalFooter>
    </ModalForm>
  </Modal>;
}

function extractNumericPrice(raw: string) {
  const cleaned = raw.replace(/[^0-9.,]/g, "");
  return formatCanonicalPrice(cleaned) ?? cleaned;
}

function PublicationForm({
  connection, provider, product, publication, chooseProvider, currencySymbol, close,
}: {
  connection: DeliveryConnection;
  provider: DeliveryProvider;
  chooseProvider: ReactNode;
  currencySymbol: string;
  product: { id: string; name: string; price: string; active: boolean };
  publication?: DeliveryPublication;
  close: () => void;
}) {
  const client = useQueryClient();
  const { notify } = useFeedback();
  const savedPrice = publication?.pendingAppPrice || publication?.appPrice || extractNumericPrice(product.price);
  const [appPrice, setAppPrice] = useState(savedPrice);
  const publish = useMutation({
    mutationFn: (normalizedPrice: string) => publishDeliveryProduct(connection.id, product.id, normalizedPrice),
    onSuccess: (result) => {
      if (result.status === "failed") {
        notify({ tone: "danger", title: provider.name + " rechazó la publicación", message: "Revisa el estado de la conexión antes de reintentar." });
      }
      void refreshQueriesAfterWrite(client, [deliveryCatalogKey, deliveryCandidatesKey]);
    },
  });
  const updatePrice = useMutation({
    mutationFn: (normalizedPrice: string) => updateDeliveryPublicationPrice(connection.id, publication!.id, normalizedPrice),
    onSuccess: () => {
      notify({ tone: "success", title: "Precio enviado", message: `Se envió el nuevo precio a ${provider.name}.` });
      void refreshQueriesAfterWrite(client, [deliveryCatalogKey, deliveryCandidatesKey]);
    },
  });
  const result = publication?.status === "published" || publication?.status === "registered"
    ? publication
    : publish.data ?? publication;
  const confirmed = result?.status === "registered" || result?.status === "published";
  const canEditConfirmed = Boolean(publication?.status === "published" && canUpdateConnectionPrice(connection));
  const validation = validateDeliveryPrice(appPrice, provider.priceStepCents, provider.name, currencySymbol);
  const priceChanged = priceToCents(appPrice) !== priceToCents(savedPrice);
  const busy = publish.isPending || updatePrice.isPending;
  const priceStates: Record<string, string> = {
    pending: "Pendiente de confirmación",
    retrying: "Sin confirmación",
    failed: "Error al actualizar",
    superseded: "Versión anterior",
    applied: "Confirmado",
  };

  return <Modal title="Publicación en delivery" size="sm" onClose={close} busy={busy}>
    <ModalForm onSubmit={(event) => {
      event.preventDefault();
      if (busy || !validation.normalized) return;
      if (!confirmed && product.active) {
        publish.mutate(validation.normalized);
      } else if (canEditConfirmed && priceChanged) {
        updatePrice.mutate(validation.normalized);
      }
    }}>
      <ModalBody>
        <p><strong>{product.name}</strong></p>
        {chooseProvider}
        {result && <p aria-live="polite"><DeliveryPublicationStatus status={result.status} /></p>}
        <p>Precio en Fudia <strong>{product.price}</strong></p>
        {(!confirmed || canEditConfirmed) ? (
          <FormField
            label={`Precio en ${provider.name}`}
            error={validation.error}
            help={`Independiente del precio en Fudia. Múltiplos de ${currencySymbol} ${(Math.max(1, provider.priceStepCents) / 100).toFixed(2)}.`}
          >
            <MoneyInput
              symbol={currencySymbol}
              value={appPrice}
              placeholder="0.00"
              aria-invalid={Boolean(validation.error)}
              disabled={busy}
              onChange={(event) => setAppPrice(event.target.value)}
            />
          </FormField>
        ) : (
          <p>Precio en {provider.name} <strong>{currencySymbol} {savedPrice}</strong></p>
        )}
        {confirmed && result?.priceSyncStatus && <>
          <p>Sincronización de precio: <Status tone={result.priceSyncStatus === "applied" ? "green" : result.priceSyncStatus === "failed" ? "red" : "orange"}>
            {priceStates[result.priceSyncStatus]}
          </Status></p>
          {result.pendingAppPrice && <p>Precio pendiente: <strong>{currencySymbol} {result.pendingAppPrice}</strong></p>}
        </>}
        {publish.error && <InlineNotice tone="danger">{publish.error.message}</InlineNotice>}
        {updatePrice.error && <InlineNotice tone="danger">{updatePrice.error.message}</InlineNotice>}
      </ModalBody>
      <ModalFooter>
        <ModalCancel label="Cerrar" />
        {!confirmed && <Button type="submit" icon={result ? "refresh" : "upload"}
          disabled={!product.active || !validation.normalized} loading={publish.isPending}>
          {publish.isPending ? "Enviando" : result ? "Reintentar envío" : "Publicar"}
        </Button>}
        {canEditConfirmed && <Button type="submit" icon="check"
          disabled={!priceChanged || !validation.normalized} loading={updatePrice.isPending}>
          {updatePrice.isPending ? "Actualizando" : "Actualizar precio"}
        </Button>}
      </ModalFooter>
    </ModalForm>
  </Modal>;
}

type PublicationTarget = { connection: DeliveryConnection; provider: DeliveryProvider };

export function PublishDeliveryDialog({
  targets, product, publications, currencySymbol, close,
}: {
  targets: PublicationTarget[];
  product: { id: string; name: string; price: string; active: boolean };
  publications: DeliveryPublication[];
  currencySymbol: string;
  close: () => void;
}) {
  const [choice, setChoice] = useState(targets[0]?.connection.id);
  const target = targets.find(({ connection }) => connection.id === choice) ?? targets[0];
  if (!target) return null;
  const publication = publications.find(({ connectionId }) => connectionId === target.connection.id);
  return <PublicationForm key={target.connection.id} {...target} product={product} publication={publication}
    currencySymbol={currencySymbol} close={close}
    chooseProvider={<FormField label="Empresa de delivery">
      <Select value={target.connection.id} onChange={(event) => setChoice(event.target.value)}>
        {targets.map(({ connection, provider }) => <option value={connection.id} key={connection.id}>{provider.name} · {connection.businessName}</option>)}
      </Select>
    </FormField>} />;
}
