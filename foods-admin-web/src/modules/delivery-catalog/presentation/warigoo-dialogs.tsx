"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button, FormField, InlineNotice, Input, Modal, ModalBody, ModalCancel, ModalFooter, ModalForm, Status,
} from "@/design-system";
import { useFeedback } from "@/providers/feedback-provider";
import { refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import {
  connectWariGoo, deliveryCatalogKey, publishToWariGoo, type DeliveryConnection, type DeliveryPublication,
} from "../infrastructure/api";

const labels = {
  pending: { text: "Pendiente de confirmación", tone: "orange" },
  registered: { text: "Registrado", tone: "blue" },
  published: { text: "Publicado", tone: "green" },
  failed: { text: "Falló el envío", tone: "red" },
} as const;

export function WariGooStatus({ status }: { status: DeliveryPublication["status"] }) {
  const { text, tone } = labels[status];
  return <Status tone={tone}>{text}</Status>;
}

export function ConnectWariGooDialog({
  company, locationName, close,
}: {
  company: { id: string; name: string };
  locationName: string;
  close: () => void;
}) {
  const [code, setCode] = useState("");
  const client = useQueryClient();
  const { notify } = useFeedback();
  const connect = useMutation({
    mutationFn: () => connectWariGoo(company.id, code.trim()),
    onSuccess: (result) => {
      notify({ tone: "success", title: "WariGoo conectado", message: `Negocio vinculado: ${result.businessName}` });
      void refreshQueriesAfterWrite(client, [deliveryCatalogKey]);
      close();
    },
  });

  return <Modal title="Conectar con WariGoo" size="sm" onClose={close} busy={connect.isPending}>
    <ModalForm onSubmit={(event) => { event.preventDefault(); if (!connect.isPending) connect.mutate(); }}>
      <ModalBody>
        <p><strong>{company.name}</strong> · {locationName}</p>
        <FormField label="Código de vinculación" help="Usa el código generado para este negocio en WariGoo.">
          <Input type="password" autoComplete="off" spellCheck={false} required value={code}
            onChange={(event) => setCode(event.target.value)} disabled={connect.isPending} />
        </FormField>
        {connect.error && <InlineNotice tone="danger">{connect.error.message}</InlineNotice>}
      </ModalBody>
      <ModalFooter>
        <ModalCancel />
        <Button type="submit" icon="link" disabled={!code.trim()} loading={connect.isPending}>
          {connect.isPending ? "Conectando" : "Conectar"}
        </Button>
      </ModalFooter>
    </ModalForm>
  </Modal>;
}

export function PublishWariGooDialog({
  connection, product, publication, close,
}: {
  connection: DeliveryConnection;
  product: { id: string; name: string; price: string; active: boolean };
  publication?: DeliveryPublication;
  close: () => void;
}) {
  const [price, setPrice] = useState("");
  const client = useQueryClient();
  const { notify } = useFeedback();
  const publish = useMutation({
    mutationFn: (appPrice: string) => publishToWariGoo(connection.id, product.id, appPrice),
    onSuccess: (result) => {
      if (result.status === "failed") {
        notify({ tone: "danger", title: "WariGoo rechazó la publicación", message: "Revisa el estado de la conexión antes de reintentar." });
      }
      void refreshQueriesAfterWrite(client, [deliveryCatalogKey]);
    },
  });
  const result = publication?.status === "published" || publication?.status === "registered"
    ? publication
    : publish.data ?? publication;
  const appPrice = result?.appPrice ?? price.trim().replace(",", ".");
  const confirmed = result?.status === "registered" || result?.status === "published";

  return <Modal title="Publicación en WariGoo" size="sm" onClose={close} busy={publish.isPending}>
    <ModalForm onSubmit={(event) => {
      event.preventDefault();
      if (!confirmed && !publish.isPending && product.active && appPrice) publish.mutate(appPrice);
    }}>
      <ModalBody>
        <p><strong>{product.name}</strong> · {connection.businessName}</p>
        {result && <p aria-live="polite"><WariGooStatus status={result.status} /></p>}
        <p>Precio en Fudia <strong>{product.price}</strong></p>
        <FormField label="Precio de venta en WariGoo (S/)" help="Ingresa el precio final del plato en múltiplos de S/ 0.10.">
          <Input inputMode="decimal" required readOnly={Boolean(result)} value={result?.appPrice ?? price}
            onChange={(event) => setPrice(event.target.value)} disabled={publish.isPending} />
        </FormField>
        {publish.error && <InlineNotice tone="danger">{publish.error.message}</InlineNotice>}
      </ModalBody>
      <ModalFooter>
        <ModalCancel label="Cerrar" />
        {!confirmed && <Button type="submit" icon={result ? "refresh" : "upload"}
          disabled={!appPrice || !product.active} loading={publish.isPending}>
          {publish.isPending ? "Enviando" : result ? "Reintentar envío" : "Publicar en WariGoo"}
        </Button>}
      </ModalFooter>
    </ModalForm>
  </Modal>;
}
