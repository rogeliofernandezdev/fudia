"use client";

import "./bulk-publish-dialog.css";
import { useEffect, useRef, useState } from "react";
import { useMutation, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, EmptyState, ErrorState, FormField, InlineNotice, Modal, ModalBody, ModalCancel, ModalFooter, ModalForm,
  RadioCheck, SearchField, Select, Skeleton, Status,
} from "@/design-system";
import { useFeedback } from "@/providers/feedback-provider";
import { formatRegionalNumber } from "@/shared/i18n/regional-format";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { refreshQueriesAfterWrite } from "@/shared/live/confirmed-queries";
import {
  deliveryCandidatesKey, deliveryCatalogKey, listDeliveryCandidates, publishDeliveryProductsBatch,
  type DeliveryConnection, type DeliveryProvider, type DeliveryPublicationCandidate, type DeliveryCandidateDestination,
} from "../infrastructure/api";
import { DeliveryPublicationStatus } from "./delivery-catalog-dialogs";

type Target = { connection: DeliveryConnection; provider: DeliveryProvider };
type FilterMode = "all" | "unpublished" | "published";
type Candidate = { target: Target; item: DeliveryCandidateDestination };
type Product = Omit<DeliveryPublicationCandidate, "destinations"> & { destinations: Candidate[] };
type PublicationBatch = { target: Target; products: Product[] };

const batchLimit = 200;
const minSearchLength = 4;

/** Shorter texts keep the unfiltered list and never reach the API. */
export function deliverySearchTerm(value: string) {
  const term = value.trim();
  return term.length >= minSearchLength ? term : "";
}

function isSelectable(item: DeliveryCandidateDestination) {
  return item.eligible && (!item.status || item.status === "failed");
}

function targetName(target: Target) {
  return `${target.provider.name} · ${target.connection.businessName}`;
}

function formatPrice(price: string, symbol: string, position: "before" | "after", decimals: number, country?: string) {
  const formatted = formatRegionalNumber(Number(price), country, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return position === "before" ? `${symbol} ${formatted}` : `${formatted} ${symbol}`;
}

async function sendBatches(batches: PublicationBatch[]) {
  // The API accepts up to 200 products per connection. Keep requests for each
  // connection sequential and preserve the outcome of every independent batch.
  const results = await Promise.all(batches.map(async ({ target, products }) => {
    let sent = 0;
    const issues: string[] = [];
    const retry: string[] = [];
    for (let offset = 0; offset < products.length; offset += batchLimit) {
      const chunk = products.slice(offset, offset + batchLimit);
      try {
        const result = await publishDeliveryProductsBatch(target.connection.id, chunk.map(({ productId }) => productId));
        const byId = new Map(result.publications.map((publication) => [publication.productId, publication]));
        const skipped = new Map(result.skipped.map((item) => [item.productId, item.message]));
        for (const product of chunk) {
          const publication = byId.get(product.productId);
          if (publication && publication.status !== "failed") {
            sent++;
            continue;
          }
          issues.push(`${product.name}: ${skipped.get(product.productId) ?? "No se confirmó el envío."}`);
          retry.push(product.productId);
        }
      } catch (error) {
        issues.push(`No pudimos confirmar el envío de ${chunk.length} platos. ${error instanceof Error ? error.message : "Revisa la conexión."}`);
        retry.push(...chunk.map(({ productId }) => productId));
      }
    }
    return { target, sent, issues, retry };
  }));
  return results;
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
      productsById.set(item.productId, { ...item, destinations: item.destinations.flatMap((destination) => {
        const target = targetsById.get(destination.connectionId);
        return target ? [{ target, item: destination }] : [];
      }) });
    }
  }
  const products = Array.from(productsById.values());
  const selectable = (product: Product) => product.destinations.some(({ target, item }) => targetsById.has(target.connection.id) && isSelectable(item));
  const activeSelected = selected.map((product) => {
    const current = productsById.get(product.productId);
    if (!current) return product;
    return { ...current, destinations: current.destinations.filter(({ target }) =>
      product.destinations.some((previous) => previous.target.connection.id === target.connection.id)) };
  }).filter(selectable);
  const selectedIds = new Set(activeSelected.map(({ productId }) => productId));
  const batches = chosen.flatMap((target) => {
    const products = activeSelected.filter((product) => product.destinations.some(({ target: destination, item }) =>
      destination.connection.id === target.connection.id && isSelectable(item)));
    return products.length ? [{ target, products }] : [];
  });
  const count = activeSelected.length;
  const visibleSelectable = products.filter(selectable);
  const allVisibleSelected = visibleSelectable.length > 0 && visibleSelectable.every(({ productId }) => selectedIds.has(productId));
  const canDeselectAll = allVisibleSelected || (visibleSelectable.length === 0 && count > 0);
  const publish = useMutation({
    mutationFn: sendBatches,
    onSuccess: async (results) => {
      const retriesByConnection = new Map(results.map(({ target, retry }) => [target.connection.id, new Set(retry)]));
      setSelected(activeSelected.flatMap((product) => {
        const destinations = product.destinations.filter(({ target }) => retriesByConnection.get(target.connection.id)?.has(product.productId));
        return destinations.length ? [{ ...product, destinations }] : [];
      }));
      const sent = results.reduce((total, result) => total + result.sent, 0);
      const hasIssues = results.some(({ issues }) => issues.length > 0);
      // The batch response is partial for both the catalogue and the candidate lists.
      await refreshQueriesAfterWrite(client, [deliveryCatalogKey, deliveryCandidatesKey], [], hasIssues ? [] : [deliveryCandidatesKey]);
      if (!hasIssues) {
        notify({ tone: "success", title: "Publicación iniciada", message: `Se iniciaron ${sent} publicaciones en ${results.length} ${results.length === 1 ? "destino" : "destinos"}.` });
        close();
      }
    },
  });

  function toggleDestination(id: string, checked: boolean) {
    setDestinations((previous) => checked ? [...previous, id] : previous.filter((value) => value !== id));
    setSelected([]);
  }

  function toggleProduct(product: Product, checked: boolean) {
    setSelected((previous) => checked ? [...previous.filter(({ productId }) => productId !== product.productId), product] : previous.filter(({ productId }) => productId !== product.productId));
  }

  function toggleAllVisible() {
    const ids = new Set(visibleSelectable.map(({ productId }) => productId));
    setSelected((previous) => canDeselectAll ? [] : [...previous.filter(({ productId }) => !ids.has(productId)), ...visibleSelectable]);
  }

  return <Modal title="Publicar en delivery" size="xl" onClose={close} busy={publish.isPending}>
    <ModalForm onSubmit={(event) => {
      event.preventDefault();
      if (ready && batches.length && !publish.isPending) publish.mutate(batches);
    }}>
      <ModalBody className="bulk-publish-body">
        <section className="bulk-publish-destinations" aria-label="Empresas de delivery">
          <h3 className="modal-section-title">Empresas de delivery</h3>
          <p className="bulk-publish-note">Elige las empresas donde quieres ofrecer tus platos.</p>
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
          {targets.length > 1 && <Button kind="ghost" disabled={publish.isPending} onClick={() => { setDestinations(chosen.length === targets.length ? [] : targets.map(({ connection }) => connection.id)); setSelected([]); }}>
            {chosen.length === targets.length ? "Quitar todos" : "Seleccionar todas las empresas"}
          </Button>}
        </section>
        <section ref={productsRef} className="bulk-publish-products" aria-label="Platos de la carta">
          <h3 className="modal-section-title">Platos de la carta</h3>
          {!chosen.length ? <EmptyState icon="motorbike" title="Elige una empresa de delivery" text="Selecciona uno o varios destinos para consultar los platos y su estado de publicación." /> : <>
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
              {(products.length > 0 || count > 0) && <div className="bulk-publish-bar">
                <span>{products.length} {products.length === 1 ? "plato" : "platos"}{candidates.hasNextPage ? " cargados" : ""} · {count} {count === 1 ? "seleccionado" : "seleccionados"}</span>
                <Button kind="ghost" onClick={toggleAllVisible} disabled={(!visibleSelectable.length && !canDeselectAll) || publish.isPending}
                  title={candidates.hasNextPage && !canDeselectAll ? "Seleccionar todos los platos cargados" : undefined}>
                  {canDeselectAll ? "Deseleccionar todos" : "Seleccionar todos"}
                </Button>
              </div>}
              {products.length === 0 ? (debouncedSearch || category || filter !== "all" ?
                <EmptyState icon="search" title="Sin coincidencias" text="Ningún plato coincide con la búsqueda o los filtros." /> :
                <EmptyState icon="utensils" title="Sin platos activos" text="Activa al menos un plato en Carta y productos para publicarlo en delivery." />) :
              <ul className="bulk-publish-list" data-multiple={chosen.length > 1} aria-label="Platos para publicar en delivery">
                {products.map((product) => {
                  const first = product.destinations[0]?.item;
                  const sharedReason = first && !first.eligible && first.reason && product.destinations.every(({ item }) =>
                    !item.eligible && item.reason === first.reason) ? first.reason : undefined;
                  return <li key={product.productId} className="bulk-publish-row">
                    <RadioCheck label={product.name} checked={selectedIds.has(product.productId)}
                      disabled={!selectable(product) || publish.isPending} onChange={(next) => toggleProduct(product, next)} />
                    <span className="bulk-publish-price">{formatPrice(product.price, currencySymbol, currencyPosition, currencyDecimals, country)}</span>
                    <div className="bulk-publish-statuses">
                      {product.destinations.map(({ target, item }) => <div key={target.connection.id} className="bulk-publish-status">
                        {chosen.length > 1 && <span>{chosen.filter(({ provider }) => provider.code === target.provider.code).length > 1 ? targetName(target) : target.provider.name}</span>}
                        {item.status ? <DeliveryPublicationStatus status={item.status} /> : <Status tone="gray">{item.eligible ? "Sin publicar" : "No elegible"}</Status>}
                        {!sharedReason && !item.eligible && item.reason && <small>{item.reason}</small>}
                      </div>)}
                    </div>
                    {sharedReason && <small className="bulk-publish-reason">{sharedReason}</small>}
                  </li>;
                })}
              </ul>}
              {candidates.hasNextPage && <div ref={moreRef} className="bulk-publish-more">
                {candidates.isFetchNextPageError && <InlineNotice tone="danger">No pudimos cargar más platos.</InlineNotice>}
                <Button kind="ghost" disabled={publish.isPending || candidates.isFetching} loading={candidates.isFetchingNextPage}
                  onClick={() => void candidates.fetchNextPage({ cancelRefetch: false })}>
                  {candidates.isFetchingNextPage ? "Cargando…" : candidates.isFetchNextPageError ? "Reintentar" : "Cargar más platos"}
                </Button>
              </div>}
            </>}
          </>}
          {publish.data?.some(({ issues }) => issues.length > 0) && publish.data.map(({ target, sent, issues }) => <InlineNotice key={target.connection.id} tone={issues.length ? "warning" : "success"} title={targetName(target)}>
            {sent} {sent === 1 ? "envío iniciado" : "envíos iniciados"}. {issues.join(" · ")}
          </InlineNotice>)}
          {publish.error && <InlineNotice tone="danger">{publish.error.message}</InlineNotice>}
        </section>
      </ModalBody>
      <ModalFooter>
        <div className="modal-action-layout">
          <ModalCancel />
          <Button type="submit" icon="upload" disabled={!ready || !batches.length} loading={publish.isPending}>
            {publish.isPending ? "Enviando…" : <>Publicar<span className="bulk-publish-action-detail"> seleccionados</span></>}
          </Button>
        </div>
      </ModalFooter>
    </ModalForm>
  </Modal>;
}
