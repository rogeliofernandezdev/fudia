"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  EmptyState,
  ErrorState,
  FormField,
  InlineNotice,
  Modal,
  ModalBody,
  ModalCancel,
  ModalFooter,
  Select,
  Skeleton,
} from "@/design-system";
import { useFeedback } from "@/providers";
import { newOperationKey } from "@/shared/api/idempotency";
import { refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import { getBenefits, saveMember } from "../infrastructure/benefits-api";
import "./benefits.css";

export function BeneficiaryAssignment({
  subjectId,
  name,
  close,
}: {
  subjectId: string;
  name: string;
  close: () => void;
}) {
  const qc = useQueryClient();
  const { notify } = useFeedback();
  const [group, setGroup] = useState<string | null>(null);
  const [key, setKey] = useState(newOperationKey);
  const workspace = useQuery({
    queryKey: ["benefits"],
    queryFn: ({ signal }) => getBenefits(signal),
    meta: { live: ["catalog", "attendance", "purchases", "access"] },
  });
  const existing = workspace.data?.members.find(
    (m) => m.kind === "staff" && m.subjectId === subjectId,
  );
  const selected = group ?? (existing?.active ? existing.groupId : "");
  const save = useMutation({
    retry: false,
    mutationFn: (groupId: string) =>
      saveMember(
        {
          kind: "staff",
          subjectId,
          groupId: groupId || existing?.groupId || "",
          active: Boolean(groupId),
        },
        key,
      ),
    onSuccess: (_, groupId) => {
      notify({
        tone: "success",
        title: groupId ? "Beneficio guardado" : "Beneficio retirado",
        message: groupId
          ? `Se guardó el grupo de descuento de «${name}».`
          : `«${name}» ya no está asociado a un grupo de descuento.`,
      });
      void refreshQueriesAfterWrite(qc, [["benefits"]]);
    },
    onError: (error) => {
      if (
        error &&
        typeof error === "object" &&
        "status" in error &&
        Number((error as { status?: unknown }).status) >= 400 &&
        Number((error as { status?: unknown }).status) < 500
      ) {
        setKey(newOperationKey());
      }
    },
  });

  return (
    <Modal title={`Beneficio de ${name}`} onClose={close} busy={save.isPending}>
      <ModalBody>
        {workspace.isPending ? (
          <Skeleton className="benefits-loading" />
        ) : workspace.isError ? (
          <ErrorState
            title="No pudimos cargar los grupos"
            text={workspace.error.message}
            onRetry={() => void workspace.refetch()}
          />
        ) : workspace.data.groups.length ? (
          <FormField label="Grupo de descuento">
            <Select value={selected} disabled={save.isPending} onChange={(e) => setGroup(e.target.value)}>
              <option value="">Sin grupo</option>
              {workspace.data.groups
                .filter((g) => g.active || g.id === existing?.groupId)
                .map((g) => (
                  <option key={g.id} value={g.id} disabled={!g.active}>
                    {g.name} · {g.percentage} %{g.active ? "" : " · Inactivo"}
                  </option>
                ))}
            </Select>
          </FormField>
        ) : (
          <EmptyState
            title="Sin grupos de descuento"
            text="Crea un grupo desde Configuración › Beneficios."
          />
        )}
        {save.error && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
      </ModalBody>
      <ModalFooter>
        <ModalCancel />
        <Button
          disabled={!workspace.data || (!selected && !existing)}
          loading={save.isPending}
          onClick={() => save.mutate(selected)}
        >
          {save.isPending ? "Guardando…" : "Guardar"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
