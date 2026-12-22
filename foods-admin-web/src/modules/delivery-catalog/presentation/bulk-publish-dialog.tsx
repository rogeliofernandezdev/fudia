"use client";

import "./bulk-publish-dialog.css";
import { useEffect, useRef, useState } from "react";
import { useMutation, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, EmptyState, ErrorState, FormField, InlineNotice, Modal, ModalBody, ModalCancel, ModalFooter, ModalForm,
  MoneyInput, RadioCheck, SearchField, Select, Skeleton, Status,
} from "@/design-system";
import { useFeedback } from "@/providers/feedback-provider";
import { formatRegionalNumber } from "@/shared/i18n/regional-format";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import {
  canUpdateConnectionPrice, formatCanonicalPrice, isPriceBelowLocal, priceToCents, validateDeliveryPrice,
} from "../domain/pricing";
import {
  deliveryCandidatesKey, deliveryCatalogKey, listDeliveryCandidates,
  publishDeliveryProductsBatch, updateDeliveryPublicationPricesBatch,
  type DeliveryConnection, type DeliveryProvider, type DeliveryPublicationCandidate, type DeliveryCandidateDestination,
} from "../infrastructure/api";
import { DeliveryPublicationStatus } from "./delivery-catalog-dialogs";

type Target = { connection: DeliveryConnection; provider: DeliveryProvider };
type FilterMode = "all" | "unpublished" | "published";
type Candidate = { target: Target; item: DeliveryCandidateDestination; retryPending?: boolean };
type Product = Omit<DeliveryPublicationCandidate, "destinations"> & { destinations: Candidate[] };
type PublishEntry = { product: Product; appPrice: string };
type PriceUpdateEntry = { key: string; productId: string; productName: string; publicationId: string; appPrice: string };
type PublishedEditMeta = { productId: string; productName: string; connectionId: string; publicationId: string; savedPrice: string };
type ConnectionWork = { target: Target; publish: PublishEntry[]; priceUpdates: PriceUpdateEntry[] };

const batchLimit = 200;
const minSearchLength = 4;

const priceSyncLabels: Record<string, { text: string; tone: "orange" | "green" | "red" }> = {
  pending: { text: "Precio pendiente", tone: "orange" },
  retrying: { text: "Precio sin confirmar", tone: "orange" },
  failed: { text: "Error al actualizar precio", tone: "red" },
};

/** Shorter texts keep the unfiltered list and never reach the API. */
export function deliverySearchTerm(value: string) {
  const term = value.trim();
  return term.length >= minSearchLength ? term : "";
}

function isSelectable(item: DeliveryCandidateDestination, retryPending = false) {
  return item.eligible && (!item.status || item.status === "failed" || (retryPending && item.status === "pending"));
}

function selectProduct(product: Product, retryPending: boolean): Product {
  return {
    ...product,
    destinations: product.destinations.filter(({ item }) => isSelectable(item, retryPending)).map((destination) => ({
      ...destination,
      retryPending: retryPending && destination.item.status === "pending",
    })),
  };
}

function targetName(target: Target) {
  return `${target.provider.name} · ${target.connection.businessName}`;
}

function priceKey(productId: string, connectionId: string) {
  return `${productId}/${connectionId}`;
}

function savedDestinationPrice(productPrice: string, item: DeliveryCandidateDestination) {
  const base = item.status === "published"
    ? (item.pendingAppPrice || item.appPrice || productPrice)
    : (item.appPrice || productPrice);
  return formatCanonicalPrice(base) ?? base;
}

function formatPrice(price: string, symbol: string, position: "before" | "after", decimals: number, country?: string) {
  const formatted = formatRegionalNumber(Number(price), country, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return position === "before" ? `${symbol} ${formatted}` : `${formatted} ${symbol}`;
}

async function sendWork(workList: ConnectionWork[]) {
  // The API accepts up to 200 items per connection. Keep requests per connection
  // sequential and preserve the outcome of every independent batch.
  return Promise.all(workList.map(async ({ target, publish, priceUpdates }) => {
    let sent = 0;
    let pricesUpdated = 0;
    const issues: string[] = [];
    const retryPublish: string[] = [];
    const retryPrices: string[] = [];

    for (let offset = 0; offset < publish.length; offset += batchLimit) {
      const chunk = publish.slice(offset, offset + batchLimit);
      try {
        const result = await publishDeliveryProductsBatch(
          target.connection.id,
          chunk.map(({ product, appPrice }) => ({ productId: product.productId, appPrice })),
        );
        const byId = new Map(result.publications.map((publication) => [publication.productId, publication]));
        const skipped = new Map(result.skipped.map((item) => [item.productId, item.message]));
        for (const { product } of chunk) {
          const publication = byId.get(product.productId);
          if (publication && publication.status !== "failed") {
            sent++;
            continue;
          }
          issues.push(`${product.name}: ${skipped.get(product.productId) ?? (publication?.status === "failed" ? "El operador rechazó el envío." : "No se devolvió el resultado del envío.")}`);
          retryPublish.push(product.productId);
        }
      } catch (error) {
        issues.push(`No pudimos confirmar el envío de ${chunk.length} platos. ${error instanceof Error ? error.message : "Revisa la conexión."}`);
        retryPublish.push(...chunk.map(({ product }) => product.productId));
      }
    }

    for (let offset = 0; offset < priceUpdates.length; offset += batchLimit) {
      const chunk = priceUpdates.slice(offset, offset + batchLimit);
      try {
        const result = await updateDeliveryPublicationPricesBatch(
          target.connection.id,
          chunk.map(({ publicationId, appPrice }) => ({ publicationId, appPrice })),
        );
        const byId = new Map(result.updated.map((publication) => [publication.id, publication]));
        const skipped = new Map(result.skipped.map((item) => [item.publicationId, item.message]));
        for (const entry of chunk) {
          const updated = byId.get(entry.publicationId);
          if (updated && updated.priceSyncStatus !== "failed") {
            pricesUpdated++;
            continue;
          }
          issues.push(`${entry.productName}: ${skipped.get(entry.publicationId) ?? "No pudimos actualizar el precio."}`);
          retryPrices.push(entry.key);
        }
      } catch (error) {
        issues.push(`No pudimos actualizar ${chunk.length} ${chunk.length === 1 ? "precio" : "precios"}. ${error instanceof Error ? error.message : "Revisa la conexión."}`);
        retryPrices.push(...chunk.map(({ key }) => key));
      }
    }

    return { target, sent, pricesUpdated, issues, retryPublish, retryPrices };
  }));
}

export function BulkPublishDeliveryDialog({
  targets, categories, currencySymbol, currencyPosition, currencyDecimals, country, close,
}: {
  targets: Target[];
  categories: { id: string; name: string }[];
  currencySymbol: string;
  currencyPosition: "before" | "after";
  currencyDecimals: number;
  country?: string;
  close: () => void;
}) {
  const [destinations, setDestinations] = useState<string[]>(() => targets.length === 1 ? [targets[0].connection.id] : []);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [selected, setSelected] = useState<Product[]>([]);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [editedPublished, setEditedPublished] = useState<Record<string, PublishedEditMeta>>({});
  const moreRef = useRef<HTMLDivElement>(null);
  const productsRef = useRef<HTMLElement>(null);
  const searchTerm = deliverySearchTerm(search);
  const searchTooShort = Boolean(search.trim()) && !searchTerm;
  const debouncedSearch = useDebouncedValue(searchTerm, 150);
  const client = useQueryClient();
  const { notify } = useFeedback();
  const chosen = targets.filter(({ connection }) => destinations.includes(connection.id));
  const filters = { connectionIds: chosen.map(({ connection }) => connection.id).sort(), q: debouncedSearch, categoryId: category, status: filter };
  const connectionKey = filters.connectionIds.join(",");
  const queryKey = [...deliveryCandidatesKey, filters];
  // Not live on purpose: this short-lived picker must not register every search
  // term in Firestore. The catalogue list keeps publication status up to date.
  const candidates = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => listDeliveryCandidates(filters, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => last.hasMore ? last.page + 1 : undefined,
    enabled: chosen.length > 0,
    gcTime: 0,
  });
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = candidates;
  const loading = candidates.isPending || searchTerm !== debouncedSearch;
  const ready = chosen.length > 0 && !loading && (!candidates.isError || candidates.isFetchNextPageError);

  useEffect(() => {
    productsRef.current?.closest(".modal-body")?.scrollTo({ top: 0 });
  }, [connectionKey, debouncedSearch, category, filter]);

  useEffect(() => {
    const marker = moreRef.current;
    const container = marker?.closest(".modal-body");
    if (!container || !marker || loading || !hasNextPage || isFetching || isFetchNextPageError) return;
    const loadMore = () => {
      if (!document.hidden && marker.getBoundingClientRect().top <= container.getBoundingClientRect().bottom + 48) {
        void fetchNextPage({ cancelRefetch: false });
      }
    };
    container.addEventListener("scroll", loadMore, { passive: true });
    return () => container.removeEventListener("scroll", loadMore);
  }, [loading, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);

  const productsById = new Map<string, Product>();
  const targetsById = new Map(chosen.map((target) => [target.connection.id, target]));
  for (const page of candidates.data?.pages ?? []) {
    for (const item of page.items) {
      productsById.set(item.productId, {
        ...item,
        destinations: item.destinations.flatMap((destination) => {
          const target = targetsById.get(destination.connectionId);
          return target ? [{ target, item: destination }] : [];
        }),
      });
    }
  }
  const products = Array.from(productsById.values());
  const selectable = (product: Product) => product.destinations.some(({ target, item, retryPending }) => targetsById.has(target.connection.id) && isSelectable(item, retryPending));
  const activeSelected = selected.map((product) => {
    const current = productsById.get(product.productId);
    if (!current) return product;
    return {
      ...current,
      destinations: current.destinations.flatMap((destination) => {
        const previous = product.destinations.find(({ target }) => target.connection.id === destination.target.connection.id);
        return previous ? [{ ...destination, retryPending: previous.retryPending }] : [];
      }),
    };
  }).filter(selectable);
  const selectedIds = new Set(activeSelected.map(({ productId }) => productId));

  const targetPlans = chosen.map((target) => {
    const publishEntries: PublishEntry[] = [];
    let invalid = false;
    for (const product of activeSelected) {
      const dest = product.destinations.find(({ target: destination, item, retryPending }) =>
        destination.connection.id === target.connection.id && isSelectable(item, retryPending));
      if (!dest) continue;
      const key = priceKey(product.productId, target.connection.id);
      const raw = priceDrafts[key] ?? savedDestinationPrice(product.price, dest.item);
      const checked = validateDeliveryPrice(raw, target.provider.priceStepCents, target.provider.name, currencySymbol);
      if (!checked.normalized) {
        invalid = true;
      } else {
        publishEntries.push({ product, appPrice: checked.normalized });
      }
    }

    const priceUpdateEntries: PriceUpdateEntry[] = [];
    if (canUpdateConnectionPrice(target.connection)) {
      for (const [key, meta] of Object.entries(editedPublished)) {
        if (meta.connectionId !== target.connection.id) continue;
        const raw = priceDrafts[key];
        if (raw === undefined) continue;
        const liveProduct = productsById.get(meta.productId);
        const liveDest = liveProduct?.destinations.find(({ target: destination }) => destination.connection.id === target.connection.id);
        if (liveDest && liveDest.item.status !== "published") continue;
        const baseline = liveProduct && liveDest ? savedDestinationPrice(liveProduct.price, liveDest.item) : meta.savedPrice;
        const draftCents = priceToCents(raw);
        const baselineCents = priceToCents(baseline);
        if (draftCents !== null && baselineCents !== null && draftCents === baselineCents) continue;
        const checked = validateDeliveryPrice(raw, target.provider.priceStepCents, target.provider.name, currencySymbol);
        if (!checked.normalized) {
          invalid = true;
        } else {
          priceUpdateEntries.push({
            key,
            productId: meta.productId,
            productName: liveProduct?.name ?? meta.productName,
            publicationId: liveDest?.item.publicationId ?? meta.publicationId,
            appPrice: checked.normalized,
          });
        }
      }
    }
    return { target, publish: publishEntries, priceUpdates: priceUpdateEntries, invalid };
  });
  const hasInvalidPrices = targetPlans.some(({ invalid }) => invalid);
  const totalPriceUpdates = targetPlans.reduce((total, { priceUpdates }) => total + priceUpdates.length, 0);
  const workList: ConnectionWork[] = targetPlans
    .filter(({ publish: publishEntries, priceUpdates }) => publishEntries.length > 0 || priceUpdates.length > 0)
    .map(({ target, publish: publishEntries, priceUpdates }) => ({ target, publish: publishEntries, priceUpdates }));

  const count = activeSelected.length;
  const visibleSelectable = products.filter(selectable);
  const allVisibleSelected = visibleSelectable.length > 0 && visibleSelectable.every(({ productId }) => selectedIds.has(productId));
  const canDeselectAll = allVisibleSelected || (visibleSelectable.length === 0 && count > 0);
  const hasPublishWork = workList.some(({ publish }) => publish.length > 0);
  const hasPriceWork = totalPriceUpdates > 0;
  const hasAnyWork = hasPublishWork || hasPriceWork;

  const publish = useMutation({
    mutationFn: sendWork,
    onSuccess: async (results) => {
      const retriesByConnection = new Map(results.map(({ target, retryPublish }) => [target.connection.id, new Set(retryPublish)]));
      const retryPriceKeys = new Set(results.flatMap(({ retryPrices }) => retryPrices));
      setSelected(activeSelected.flatMap((product) => {
        const nextDestinations = product.destinations
          .filter(({ target }) => retriesByConnection.get(target.connection.id)?.has(product.productId))
          .map((destination) => ({ ...destination, retryPending: true }));
        return nextDestinations.length ? [{ ...product, destinations: nextDestinations }] : [];
      }));
      setEditedPublished((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => retryPriceKeys.has(key))));
      setPriceDrafts((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => {
        const [prodId, connId] = key.split("/");
        return retryPriceKeys.has(key) || Boolean(retriesByConnection.get(connId)?.has(prodId));
      })));
      const sent = results.reduce((total, result) => total + result.sent, 0);
      const updated = results.reduce((total, result) => total + result.pricesUpdated, 0);
      const hasIssues = results.some(({ issues }) => issues.length > 0);
      // The batch response is partial for both the catalogue and the candidate lists.
      await refreshQueriesAfterWrite(client, [deliveryCatalogKey, deliveryCandidatesKey], [], hasIssues ? [] : [deliveryCandidatesKey]);
      if (!hasIssues) {
        const parts: string[] = [];
        if (sent > 0) parts.push(`${sent} ${sent === 1 ? "publicación iniciada" : "publicaciones iniciadas"}`);
        if (updated > 0) parts.push(`${updated} ${updated === 1 ? "precio actualizado" : "precios actualizados"}`);
        notify({
          tone: "success",
          title: sent > 0 && updated > 0 ? "Cambios enviados a delivery" : updated > 0 ? "Precios actualizados" : "Publicación iniciada",
          message: `${parts.join(" · ")} en ${results.length} ${results.length === 1 ? "destino" : "destinos"}.`,
        });
        close();
      }
    },
  });

  function resetDrafts() {
    setSelected([]);
    setPriceDrafts({});
    setEditedPublished({});
  }

  function toggleDestination(id: string, checked: boolean) {
    setDestinations((previous) => checked ? [...previous, id] : previous.filter((value) => value !== id));
    resetDrafts();
  }

  function toggleProduct(product: Product, checked: boolean) {
    setSelected((previous) => checked
      ? [...previous.filter(({ productId }) => productId !== product.productId), selectProduct(product, true)]
      : previous.filter(({ productId }) => productId !== product.productId));
  }

  function toggleAllVisible() {
    const ids = new Set(visibleSelectable.map(({ productId }) => productId));
    setSelected((previous) => canDeselectAll
      ? []
      : [...previous.filter(({ productId }) => !ids.has(productId)), ...visibleSelectable.map((product) => selectProduct(product, false))]);
  }

  function changeDestinationPrice(product: Product, destination: Candidate, nextValue: string) {
    const key = priceKey(product.productId, destination.target.connection.id);
    setPriceDrafts((previous) => ({ ...previous, [key]: nextValue }));
    if (destination.item.status === "published" && destination.item.publicationId && canUpdateConnectionPrice(destination.target.connection)) {
      const savedPrice = savedDestinationPrice(product.price, destination.item);
      setEditedPublished((previous) => ({
        ...previous,
        [key]: {
          productId: product.productId,
          productName: product.name,
          connectionId: destination.target.connection.id,
          publicationId: destination.item.publicationId as string,
          savedPrice,
        },
      }));
      return;
    }
    if (isSelectable(destination.item, true) && !selectedIds.has(product.productId)) {
      toggleProduct(product, true);
    }
  }

  const singleTarget = chosen.length === 1 ? chosen[0] : null;
  const submitLabel = hasPublishWork && hasPriceWork
    ? "Guardar y publicar"
    : hasPriceWork
      ? "Actualizar precios"
      : <>Publicar<span className="bulk-publish-action-detail"> seleccionados</span></>;

  return <Modal title="Publicar en delivery" size="xl" onClose={close} busy={publish.isPending}>
    <ModalForm onSubmit={(event) => {
      event.preventDefault();
      if (ready && hasAnyWork && !hasInvalidPrices && !publish.isPending) publish.mutate(workList);
    }}>
      <ModalBody className="bulk-publish-body">
        <section className="bulk-publish-destinations" aria-label="Empresas de delivery">
          <h3 className="modal-section-title">Empresas de delivery</h3>
          <p className="bulk-publish-note">Elige las empresas donde quieres ofrecer tus platos y define el precio para cada canal.</p>
          <div className="bulk-publish-targets">
            {targets.map((target) => {
              const { connection, provider } = target;
              const checked = destinations.includes(connection.id);
              return <div key={connection.id} className="bulk-publish-target" data-selected={checked}>
                <RadioCheck label={provider.name} checked={checked}
                  disabled={publish.isPending} onChange={(next) => toggleDestination(connection.id, next)} />
              </div>;
            })}
          </div>
          {targets.length > 1 && <Button kind="ghost" disabled={publish.isPending} onClick={() => {
            setDestinations(chosen.length === targets.length ? [] : targets.map(({ connection }) => connection.id));
            resetDrafts();
          }}>
            {chosen.length === targets.length ? "Quitar todos" : "Seleccionar todas las empresas"}
          </Button>}
        </section>
        <section ref={productsRef} className="bulk-publish-products" aria-label="Platos de la carta">
          <h3 className="modal-section-title">Platos de la carta</h3>
          {!chosen.length ? <EmptyState icon="motorbike" title="Elige una empresa de delivery" text="Selecciona uno o varios destinos para consultar los platos, sus precios de canal y su estado de publicación." /> : <>
            <div className="bulk-publish-controls">
              <SearchField label="Buscar platos para publicar" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar plato..."
                aria-describedby={searchTooShort ? "bulk-publish-search-hint" : undefined} />
              {searchTooShort && <p id="bulk-publish-search-hint" className="bulk-publish-note" role="status">Escribe al menos {minSearchLength} letras para buscar.</p>}
              <div className="bulk-publish-filters">
                <FormField label="Categoría"><Select aria-label="Categoría" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">Todas</option>{categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}<option value="uncategorized">Sin categoría</option>
                </Select></FormField>
                <FormField label="Publicación"><Select aria-label="Publicación" value={filter} onChange={(event) => setFilter(event.target.value as FilterMode)}>
                  <option value="all">Todos</option><option value="unpublished">Por publicar</option><option value="published">Publicados</option>
                </Select></FormField>
              </div>
            </div>
            {loading ? <div className="bulk-publish-skeleton" aria-busy="true" aria-label="Cargando platos">
              {Array.from({ length: 10 }, (_, index) => <Skeleton key={index} width="100%" height="var(--size-44)" />)}
            </div> : candidates.isError && !candidates.isFetchNextPageError ? <ErrorState title="No pudimos consultar los platos" text={candidates.error?.message}
              onRetry={() => void candidates.refetch()} retrying={candidates.isFetching} /> : <>
              {(products.length > 0 || count > 0 || totalPriceUpdates > 0) && <div className="bulk-publish-bar">
                <span>
                  {products.length} {products.length === 1 ? "plato" : "platos"}{candidates.hasNextPage ? " cargados" : ""}
                  {" · "}{count} {count === 1 ? "seleccionado" : "seleccionados"}
                  {totalPriceUpdates > 0 && ` · ${totalPriceUpdates} ${totalPriceUpdates === 1 ? "precio por actualizar" : "precios por actualizar"}`}
                </span>
                <Button kind="ghost" onClick={toggleAllVisible} disabled={(!visibleSelectable.length && !canDeselectAll) || publish.isPending}
                  title={candidates.hasNextPage && !canDeselectAll ? "Seleccionar todos los platos cargados" : undefined}>
                  {canDeselectAll ? "Deseleccionar todos" : "Seleccionar todos"}
                </Button>
              </div>}
              {products.length === 0 ? (debouncedSearch || category || filter !== "all" ?
                <EmptyState icon="search" title="Sin coincidencias" text="Ningún plato coincide con la búsqueda o los filtros." /> :
                <EmptyState icon="utensils" title="Sin platos activos" text="Activa al menos un plato en Carta y productos para publicarlo en delivery." />) :
              <div className="bulk-publish-table">
                {singleTarget && <div className="bulk-publish-head" aria-hidden="true">
                  <span>Plato</span>
                  <span>Precio en {singleTarget.provider.name}</span>
                  <span>Estado</span>
                </div>}
                <ul className="bulk-publish-list" data-multiple={chosen.length > 1} aria-label="Platos para publicar en delivery">
                  {products.map((product) => {
                    const first = product.destinations[0]?.item;
                    const sharedReason = first && !first.eligible && first.reason && product.destinations.every(({ item }) =>
                      !item.eligible && item.reason === first.reason) ? first.reason : undefined;
                    const formattedLocal = formatPrice(product.price, currencySymbol, currencyPosition, currencyDecimals, country);

                    if (singleTarget) {
                      const dest = product.destinations[0];
                      const item = dest?.item;
                      const key = dest ? priceKey(product.productId, dest.target.connection.id) : "";
                      const savedValue = item ? savedDestinationPrice(product.price, item) : product.price;
                      const currentValue = key ? (priceDrafts[key] ?? savedValue) : savedValue;
                      const isPublished = item?.status === "published";
                      const canEditPublished = Boolean(isPublished && item?.publicationId && canUpdateConnectionPrice(singleTarget.connection));
                      const canEditPrice = Boolean(dest && item?.eligible && (isSelectable(item, true) || canEditPublished));
                      const shouldValidate = Boolean(dest && (selectedIds.has(product.productId) || key in priceDrafts) && canEditPrice);
                      const validation = shouldValidate && dest
                        ? validateDeliveryPrice(currentValue, dest.target.provider.priceStepCents, dest.target.provider.name, currencySymbol)
                        : { normalized: currentValue };
                      const belowLocal = Boolean(item?.eligible && (isPublished || selectedIds.has(product.productId) || key in priceDrafts) && !validation.error && isPriceBelowLocal(currentValue, product.price));
                      const syncBadge = isPublished && item?.priceSyncStatus ? priceSyncLabels[item.priceSyncStatus] : undefined;

                      return <li key={product.productId} className="bulk-publish-row">
                        <div className="bulk-publish-product">
                          <RadioCheck label={product.name} checked={selectedIds.has(product.productId)}
                            disabled={!product.destinations.some(({ item: candidate }) => isSelectable(candidate, true)) || publish.isPending}
                            onChange={(next) => toggleProduct(product, next)} />
                          <small className="bulk-publish-local">Fudia: {formattedLocal}</small>
                        </div>
                        <div className="bulk-publish-price-cell">
                          {dest && canEditPrice ? <>
                            <span className="bulk-publish-mobile-label">Precio en {singleTarget.provider.name}</span>
                            <MoneyInput
                              symbol={currencySymbol}
                              position={currencyPosition}
                              value={currentValue}
                              placeholder="0.00"
                              aria-label={`Precio de ${product.name} en ${singleTarget.provider.name}`}
                              aria-invalid={Boolean(validation.error)}
                              disabled={publish.isPending}
                              onChange={(event) => changeDestinationPrice(product, dest, event.target.value)}
                            />
                          </> : item?.eligible && isPublished ? (
                            <span className="bulk-publish-price">{formatPrice(savedValue, currencySymbol, currencyPosition, currencyDecimals, country)}</span>
                          ) : (
                            <span className="bulk-publish-price bulk-publish-price-muted">—</span>
                          )}
                        </div>
                        <div className="bulk-publish-statuses">
                          {dest && <div className="bulk-publish-status">
                            {item.status ? <DeliveryPublicationStatus status={item.status} /> : <Status tone="gray">{item.eligible ? "Sin publicar" : "No elegible"}</Status>}
                            {syncBadge && <Status tone={syncBadge.tone}>{syncBadge.text}</Status>}
                          </div>}
                        </div>
                        {validation.error && <small className="bulk-publish-error" role="alert">{validation.error}</small>}
                        {belowLocal && <small className="bulk-publish-warning">Menor al precio en Fudia ({formattedLocal}).</small>}
                        {isPublished && !canEditPublished && <small className="bulk-publish-reason">Verifica la conexión para editar precios publicados.</small>}
                        {sharedReason && <small className="bulk-publish-reason">{sharedReason}</small>}
                      </li>;
                    }

                    return <li key={product.productId} className="bulk-publish-row">
                      <div className="bulk-publish-product">
                        <RadioCheck label={product.name} checked={selectedIds.has(product.productId)}
                          disabled={!product.destinations.some(({ item }) => isSelectable(item, true)) || publish.isPending}
                          onChange={(next) => toggleProduct(product, next)} />
                      </div>
                      <span className="bulk-publish-price">Fudia: {formattedLocal}</span>
                      <div className="bulk-publish-statuses">
                        {product.destinations.map((dest) => {
                          const { target, item } = dest;
                          const label = chosen.filter(({ provider }) => provider.code === target.provider.code).length > 1
                            ? targetName(target)
                            : target.provider.name;
                          const key = priceKey(product.productId, target.connection.id);
                          const savedValue = savedDestinationPrice(product.price, item);
                          const currentValue = priceDrafts[key] ?? savedValue;
                          const isPublished = item.status === "published";
                          const canEditPublished = Boolean(isPublished && item.publicationId && canUpdateConnectionPrice(target.connection));
                          const canEditPrice = Boolean(item.eligible && (isSelectable(item, true) || canEditPublished));
                          const shouldValidate = Boolean((selectedIds.has(product.productId) || key in priceDrafts) && canEditPrice);
                          const validation = shouldValidate
                            ? validateDeliveryPrice(currentValue, target.provider.priceStepCents, label, currencySymbol)
                            : { normalized: currentValue };
                          const belowLocal = Boolean(item.eligible && (isPublished || selectedIds.has(product.productId) || key in priceDrafts) && !validation.error && isPriceBelowLocal(currentValue, product.price));
                          const syncBadge = isPublished && item.priceSyncStatus ? priceSyncLabels[item.priceSyncStatus] : undefined;

                          return <div key={target.connection.id} className="bulk-publish-dest-row">
                            <span className="bulk-publish-dest-name">{label}</span>
                            <div className="bulk-publish-price-cell">
                              {canEditPrice ? (
                                <MoneyInput
                                  symbol={currencySymbol}
                                  position={currencyPosition}
                                  value={currentValue}
                                  placeholder="0.00"
                                  aria-label={`Precio de ${product.name} en ${label}`}
                                  aria-invalid={Boolean(validation.error)}
                                  disabled={publish.isPending}
                                  onChange={(event) => changeDestinationPrice(product, dest, event.target.value)}
                                />
                              ) : item.eligible && isPublished ? (
                                <span className="bulk-publish-price">{formatPrice(savedValue, currencySymbol, currencyPosition, currencyDecimals, country)}</span>
                              ) : (
                                <span className="bulk-publish-price bulk-publish-price-muted">—</span>
                              )}
                            </div>
                            <div className="bulk-publish-status">
                              {item.status ? <DeliveryPublicationStatus status={item.status} /> : <Status tone="gray">{item.eligible ? "Sin publicar" : "No elegible"}</Status>}
                              {syncBadge && <Status tone={syncBadge.tone}>{syncBadge.text}</Status>}
                            </div>
                            {validation.error && <small className="bulk-publish-dest-error" role="alert">{validation.error}</small>}
                            {belowLocal && <small className="bulk-publish-dest-warning">Menor al precio en Fudia ({formattedLocal}).</small>}
                            {!sharedReason && !item.eligible && item.reason && <small className="bulk-publish-dest-note">{item.reason}</small>}
                          </div>;
                        })}
                      </div>
                      {sharedReason && <small className="bulk-publish-reason">{sharedReason}</small>}
                    </li>;
                  })}
                </ul>
              </div>}
              {candidates.hasNextPage && <div ref={moreRef} className="bulk-publish-more">
                {candidates.isFetchNextPageError && <InlineNotice tone="danger">No pudimos cargar más platos.</InlineNotice>}
                <Button kind="ghost" disabled={publish.isPending || candidates.isFetching} loading={candidates.isFetchingNextPage}
                  onClick={() => void candidates.fetchNextPage({ cancelRefetch: false })}>
                  {candidates.isFetchingNextPage ? "Cargando…" : candidates.isFetchNextPageError ? "Reintentar" : "Cargar más platos"}
                </Button>
              </div>}
            </>}
          </>}
          {publish.data?.some(({ issues }) => issues.length > 0) && publish.data.map(({ target, sent, pricesUpdated, issues }) => {
            const parts: string[] = [];
            if (sent > 0) parts.push(`${sent} ${sent === 1 ? "envío iniciado" : "envíos iniciados"}`);
            if (pricesUpdated > 0) parts.push(`${pricesUpdated} ${pricesUpdated === 1 ? "precio actualizado" : "precios actualizados"}`);
            return <InlineNotice key={target.connection.id} tone={issues.length ? "warning" : "success"} title={target.provider.name}>
              {parts.length ? `${parts.join(" · ")}. ` : ""}{issues.join(" · ")}
            </InlineNotice>;
          })}
          {publish.error && <InlineNotice tone="danger">{publish.error.message}</InlineNotice>}
        </section>
      </ModalBody>
      <ModalFooter>
        <div className="modal-action-layout">
          <ModalCancel />
          <Button type="submit" icon="upload" disabled={!ready || !hasAnyWork || hasInvalidPrices} loading={publish.isPending}>
            {publish.isPending ? "Enviando…" : submitLabel}
          </Button>
        </div>
      </ModalFooter>
    </ModalForm>
  </Modal>;
}
