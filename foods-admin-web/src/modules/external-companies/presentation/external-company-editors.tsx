"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { useForm, useWatch } from "react-hook-form";
import { focusManager, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, CheckGroup, ErrorState, FormField, InlineNotice, Input, Modal, ModalBody, ModalCancel,
  ModalFooter, ModalForm, Skeleton, Textarea,
} from "@/design-system";
import { cacheConfirmedQuery } from "@/shared/live/confirmed-queries";
import { newOperationKey } from "@/shared/api/idempotency";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import type { Classification, ClassificationDraft, CompanyDraft, Country, ExternalCompany } from "../domain/types";
import { externalCompanySource, getExternalCompanies, getExternalCompany, saveClassification, saveExternalCompany } from "../infrastructure/api";

function companyDraft(company?: ExternalCompany): CompanyDraft {
  return {
    name: company?.name ?? "", tradeName: company?.tradeName ?? "",
    email: company?.email ?? "", phone: company?.phone ?? "",
    documentNumber: company?.documentNumber ?? "", typeIds: company?.types.map((type) => type.id) ?? [],
    version: company?.version,
  };
}

export function CompanyEditor({
  initial, countries, types, defaultCountry, canClassify, close, saved,
}: {
  initial?: ExternalCompany;
  countries: Country[];
  types: Classification[];
  defaultCountry: string;
  canClassify: boolean;
  close: () => void;
  saved: (company: ExternalCompany) => void;
}) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(initial);
  const [operationKey] = useState(newOperationKey);
  const { register, control, handleSubmit, setValue, getValues, reset, formState } = useForm<CompanyDraft>({
    defaultValues: companyDraft(initial),
  });
  const country = selected?.country || defaultCountry;
  const number = useWatch({ control, name: "documentNumber" });
  const selectedTypes = useWatch({ control, name: "typeIds" }) ?? [];
  const fiscalCountry = countries.find((entry) => entry.code === country);
  const docType = fiscalCountry?.documentType ?? (country === selected?.country ? selected.documentType : "");
  const documentNumber = number.trim();
  const isRuc = docType === "RUC";
  const searchNumber = isRuc ? documentNumber.replace(/[ -]/g, "") : documentNumber;
  const invalidRuc = isRuc && (!/^\d*$/.test(searchNumber) || searchNumber.length > 11);
  const incompleteRuc = isRuc && Boolean(documentNumber) && searchNumber.length !== 11;
  const exact = !isRuc || searchNumber.length === 11;
  const lookupMode = exact ? "document" : "prefix";
  const lookupValue = searchNumber;
  const debouncedValue = useDebouncedValue(lookupValue);
  const visible = useSyncExternalStore(focusManager.subscribe, () => focusManager.isFocused(), () => true);
  const needsLookup = !selected && Boolean(lookupValue);
  const isCurrentLookup = visible && needsLookup && Boolean(country) && !invalidRuc
    && (!isRuc || searchNumber.length >= 4) && lookupValue === debouncedValue;
  const reuse = useCallback((company: ExternalCompany) => {
    const key = ["external-company", company.id];
    cacheConfirmedQuery(queryClient, key, externalCompanySource(company.id), company);
    const current = queryClient.getQueryData<ExternalCompany>(key) ?? company;
    setSelected(current);
    reset(companyDraft(current));
  }, [queryClient, reset]);
  const detail = useQuery({
    queryKey: ["external-company", selected?.id],
    queryFn: ({ signal }) => getExternalCompany(selected!.id, signal),
    enabled: Boolean(selected),
    initialData: selected,
    staleTime: initial ? 0 : Infinity,
    // An exact lookup already returns the complete authorized DTO. Keep its
    // detail live without repeating that read when the form is filled.
    meta: { live: ["catalog", "purchases", "delivery", "access"] },
  });
  const lookup = useQuery({
    queryKey: ["external-company-lookup", country, lookupMode, debouncedValue],
    enabled: isCurrentLookup,
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await getExternalCompanies({
        ...(exact ? { documentNumber: debouncedValue } : { documentPrefix: debouncedValue }),
        pageSize: 5,
      }, signal);
      const value = getValues("documentNumber").trim();
      const current = isRuc ? value.replace(/[ -]/g, "") : value;
      if (!signal.aborted && exact && current === debouncedValue && result.items[0]) {
        reuse(result.items[0]);
      }
      return result;
    },
  });
  const save = useMutation({
    mutationFn: (values: CompanyDraft) => {
      const typesChanged = formState.dirtyFields.typeIds;
      return saveExternalCompany(selected?.id, {
        ...values,
        typeIds: !selected || (canClassify && typesChanged) ? values.typeIds : undefined,
      }, operationKey);
    },
    onSuccess: saved,
  });
  const blocked = Boolean(selected && detail.data && selected.version !== detail.data.version);
  const candidates = isCurrentLookup ? lookup.data?.items ?? [] : [];
  const existingMatch = lookupMode === "document" ? candidates[0] : undefined;
  const hasClassification = Boolean(selected) || types.some((type) => type.active && selectedTypes.includes(type.id));
  const canSubmit = Boolean(searchNumber) && !blocked && !invalidRuc && !incompleteRuc && hasClassification
    && (!needsLookup || (isCurrentLookup && lookup.isSuccess && !existingMatch));
  const busy = save.isPending;

  const documentField = register("documentNumber");

  return <Modal title={selected ? "Editar empresa externa" : "Nueva empresa externa"} size="md"
    onClose={close} dirty={formState.isDirty} busy={busy}>
    <ModalForm onSubmit={handleSubmit((values) => { if (canSubmit) save.mutate(values); })} inert={busy}>
      <ModalBody className="external-company-body">
        <div className="external-companies-sections">
          {detail.isError && <ErrorState title="No pudimos cargar la empresa" text={detail.error.message} onRetry={() => void detail.refetch()} />}
          {blocked && <InlineNotice tone="warning">La empresa cambió mientras editabas. Conservamos tus datos. Abre el registro nuevamente para revisar el cambio antes de guardar.</InlineNotice>}
          {selected?.needsReview && <InlineNotice tone="warning">Verifica el documento fiscal de esta empresa.</InlineNotice>}
          <div className="external-companies-editor">
            <FormField label={isRuc ? "RUC" : "Número de documento fiscal"}
              error={invalidRuc ? "Ingresa un RUC de 11 dígitos." : undefined}>
              <Input required {...documentField} maxLength={40} autoComplete="off"
                loading={isCurrentLookup && lookup.isFetching} loadingLabel="Buscando empresa"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  const normalized = isRuc ? value.trim().replace(/[ -]/g, "") : value.trim();
                  if (!initial && selected && normalized !== selected.documentNumber) {
                    setSelected(undefined);
                    reset(companyDraft());
                    setValue("documentNumber", value, { shouldDirty: true });
                  } else {
                    void documentField.onChange(event);
                  }
                }}
                inputMode={isRuc ? "numeric" : "text"} placeholder={isRuc ? "Ej. 20123456789" : "Ej. 0012345-K"} />
            </FormField>
            <div className="form-grid external-companies-identity-grid">
              <FormField label="Razón social"><Input required maxLength={180} autoComplete="organization" {...register("name")} placeholder="Ej. Inversiones Torres S.A.C." /></FormField>
              <FormField label="Nombre comercial" optional><Input maxLength={180} {...register("tradeName")} placeholder="Ej. Andina Market" /></FormField>
            </div>
            {isCurrentLookup && (lookup.isError || (!exact && candidates.length > 0)) && <div role="region" aria-label="Coincidencias de documento" className="external-companies-editor">
              {lookup.error && <ErrorState title="No pudimos buscar coincidencias" text={lookup.error.message} onRetry={() => void lookup.refetch()} />}
              {lookupMode !== "document" && candidates.length > 0 && <div className="external-companies-matches">
                {candidates.map((item) => <Button key={item.id} kind="secondary" onClick={() => reuse(item)}>
                  {item.name}{item.documentNumber && " · " + item.documentNumber}
                </Button>)}
              </div>}
            </div>}
          </div>
          <div className="form-grid">
            <FormField label="Teléfono" optional><Input type="tel" inputMode="tel" maxLength={40} autoComplete="tel" {...register("phone")} placeholder="Ej. 987 654 321" /></FormField>
            <FormField label="Correo electrónico" optional><Input type="email" inputMode="email" maxLength={180} autoComplete="email" {...register("email")} placeholder="contacto@empresa.com" /></FormField>
          </div>
          <FormField label="Clasificaciones" as="div">
            {types.some((type) => type.active || selectedTypes.includes(type.id)) ? <CheckGroup label="Clasificaciones" values={selectedTypes}
              disabled={busy || (Boolean(selected) && !canClassify)}
              onChange={(values) => setValue("typeIds", values, { shouldDirty: true })}
              options={types.filter((type) => type.active || selectedTypes.includes(type.id)).map((type) => ({
                value: type.id, label: type.active ? type.name : `${type.name} · Inactiva`,
              }))} /> : <p className="field-help">No hay clasificaciones disponibles.</p>}
          </FormField>
          {save.error && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
        </div>
      </ModalBody>
      <ModalFooter>
        <ModalCancel />
        <Button type="submit" icon="check" loading={busy} disabled={busy || !canSubmit || detail.isError}>{busy ? "Guardando…" : "Guardar"}</Button>
      </ModalFooter>
    </ModalForm>
  </Modal>;
}

export function ClassificationEditor({ initial, current, close, saved }: {
  initial?: Classification;
  current?: Classification;
  close: () => void;
  saved: (classification: Classification) => void;
}) {
  const [key] = useState(newOperationKey);
  const { register, handleSubmit, formState } = useForm<ClassificationDraft>({
    defaultValues: { name: initial?.name ?? "", description: initial?.description ?? "", active: initial?.active ?? true, version: initial?.version },
  });
  const changed = Boolean(initial && current && initial.version !== current.version);
  const save = useMutation({
    mutationFn: (draft: ClassificationDraft) => saveClassification(initial?.id, draft, key),
    onSuccess: saved,
  });
  return <Modal title={initial ? "Editar clasificación" : "Nueva clasificación"} onClose={close} dirty={formState.isDirty} busy={save.isPending}>
    <ModalForm onSubmit={handleSubmit((input) => { if (!changed) save.mutate(input); })}>
      <ModalBody>
        <div className="external-companies-editor">
          {changed && <InlineNotice tone="warning">La clasificación cambió. Conservamos tus datos mientras revisas el cambio.</InlineNotice>}
          <FormField label="Nombre"><Input required autoFocus maxLength={80} {...register("name")} /></FormField>
          <FormField label="Descripción" optional><Textarea rows={3} maxLength={500} {...register("description")} /></FormField>
          {save.isPending && <Skeleton />}
          {save.error && <InlineNotice tone="danger">{save.error.message}</InlineNotice>}
        </div>
      </ModalBody>
      <ModalFooter><ModalCancel /><Button type="submit" loading={save.isPending} disabled={save.isPending || changed}>Guardar</Button></ModalFooter>
    </ModalForm>
  </Modal>;
}
