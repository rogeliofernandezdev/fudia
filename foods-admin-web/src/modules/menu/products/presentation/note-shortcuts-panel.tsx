"use client";
import {useMemo,useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {
 Button,
 ChoiceGroup,
 ConfirmDialog,
 DataTable,
 EmptyState,
 ErrorState,
 FormField,
 Icon,
 Input,
 Modal,
 ModalBody,
 ModalCancel,
 ModalFooter,
 ModalForm,
 Pagination,
 RowActionButton,
 SearchField,
 Select,
 Status,
 Tag,
 type IconName,
} from "@/design-system";
import {useFeedback,useSession} from "@/providers";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {
 cleanShortcutLabel,
 normalizeShortcutText,
 type NoteShortcut,
 type NoteShortcutDraft,
 type NoteShortcutScope,
 type NoteShortcutScopeOption,
} from "../domain/note-shortcuts";
import {
 createNoteShortcut,
 deleteNoteShortcut,
 listNoteShortcuts,
 updateNoteShortcut,
} from "../infrastructure/note-shortcuts-api";

const emptyDraft: NoteShortcutDraft = {label: "", scope: "all", sortOrder: 0, active: true};
const scopeIcons: Record<NoteShortcutScope, IconName> = {
 all: "note",
 kitchen: "cookingPot",
 bar: "drink",
};

export function NoteShortcutsPanel({
 canManage,
 draft,
 onDraftChange,
}: {
 canManage: boolean;
 draft: NoteShortcutDraft | null;
 onDraftChange: (draft: NoteShortcutDraft | null) => void;
}) {
 const client = useQueryClient();
 const {notify} = useFeedback();
 const {organization} = useSession();
 const [search, setSearch] = useState("");
 const debouncedSearch = useDebouncedValue(search);
 const [scopeFilter, setScopeFilter] = useState("");
 const [statusFilter, setStatusFilter] = useState("");
 const [page, setPage] = useState(1);
 const [pageSize, setPageSize] = useState(10);
 const [deleteTarget, setDeleteTarget] = useState<NoteShortcut | null>(null);

 const query = useQuery({
  queryKey: ["note-shortcuts", organization?.id],
  queryFn: () => listNoteShortcuts(),
 });

 const scopeOptions = useMemo(() => query.data?.scopeOptions ?? [], [query.data?.scopeOptions]);
 const scopeLabels = useMemo(
  () => Object.fromEntries(scopeOptions.map((option) => [option.value, option.label])),
  [scopeOptions],
 );

 function invalidate() {
  void client.invalidateQueries({queryKey: ["note-shortcuts"]});
 }

 const save = useMutation({
  mutationFn: (input: NoteShortcutDraft) =>
   input.id
    ? updateNoteShortcut(input.id, {
       label: input.label,
       scope: input.scope,
       sortOrder: input.sortOrder,
       active: input.active,
      })
    : createNoteShortcut({
       label: input.label,
       scope: input.scope,
       sortOrder: input.sortOrder,
      }),
  onSuccess: (_, variables) => {
   onDraftChange(null);
   invalidate();
   notify({
    tone: "success",
    title: variables.id ? "Atajo actualizado" : "Atajo registrado",
    message: "Ya está disponible como chip rápido al escribir notas en la comanda.",
   });
  },
  onError: (error) => notify({tone: "danger", title: "No se pudo guardar el atajo", message: error.message}),
 });

 const toggleActive = useMutation({
  mutationFn: (item: NoteShortcut) =>
   updateNoteShortcut(item.id, {
    label: item.label,
    scope: item.scope,
    sortOrder: item.sortOrder,
    active: !item.active,
   }),
  onSuccess: (_, item) => {
   invalidate();
   notify({
    tone: "success",
    title: item.active ? "Atajo desactivado" : "Atajo activado",
    message: item.active ? "Dejó de aparecer en la comanda." : "Volvió a mostrarse en la comanda.",
   });
  },
  onError: (error) => notify({tone: "danger", title: "No se pudo cambiar el estado", message: error.message}),
 });

 const remove = useMutation({
  mutationFn: (id: string) => deleteNoteShortcut(id),
  onSuccess: () => {
   setDeleteTarget(null);
   invalidate();
   notify({
    tone: "success",
    title: "Atajo eliminado",
    message: "El atajo fue retirado del catálogo de notas rápidas.",
   });
  },
  onError: (error) => {
   setDeleteTarget(null);
   notify({tone: "danger", title: "No se pudo eliminar el atajo", message: error.message});
  },
 });

 const filtered = useMemo(() => {
  const items = query.data?.items ?? [];
  const needle = normalizeShortcutText(debouncedSearch);
  return items.filter((item) => {
   if (needle && !normalizeShortcutText(item.label).includes(needle)) return false;
   if (scopeFilter && item.scope !== scopeFilter) return false;
   if (statusFilter === "active" && !item.active) return false;
   if (statusFilter === "inactive" && item.active) return false;
   return true;
  });
 }, [query.data?.items, debouncedSearch, scopeFilter, statusFilter]);

 const lastPage = Math.max(1, Math.ceil(filtered.length / pageSize));
 const safePage = Math.min(page, lastPage);
 const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
 const hasFilters = Boolean(search || scopeFilter || statusFilter);

 return (
  <>
   <section className="panel management catalog-panel">
    <div className="toolbar">
     <SearchField
      label="Buscar atajos de nota"
      value={search}
      onChange={(event) => {
       setSearch(event.target.value);
       setPage(1);
      }}
      placeholder="Buscar atajo..."
     />
     <Select
      chip
      aria-label="Filtrar atajos por destino"
      value={scopeFilter}
      onChange={(event) => {
       setScopeFilter(event.target.value);
       setPage(1);
      }}
     >
      <option value="">Todos los destinos</option>
      {scopeOptions.map((option) => (
       <option key={option.value} value={option.value}>
        {option.label}
       </option>
      ))}
     </Select>
     <Select
      chip
      aria-label="Filtrar atajos por estado"
      value={statusFilter}
      onChange={(event) => {
       setStatusFilter(event.target.value);
       setPage(1);
      }}
     >
      <option value="">Todos los estados</option>
      <option value="active">Activos</option>
      <option value="inactive">Inactivos</option>
     </Select>
    </div>

    {query.isLoading ? (
     <ShortcutTableSkeleton columns={canManage ? 5 : 4} />
    ) : query.isError ? (
     <ErrorState
      title="No pudimos cargar los atajos de nota"
      text={query.error.message}
      onRetry={() => void query.refetch()}
      retrying={query.isFetching}
     />
    ) : !filtered.length ? (
     hasFilters ? (
      <EmptyState
       icon="search"
       title="Sin coincidencias"
       text="Ningún atajo coincide con la búsqueda o los filtros."
      />
     ) : (
      <EmptyState
       icon="note"
       title="Aún no hay atajos de nota"
       text={
        canManage
         ? "Registra frases cortas como «Sin ají», «Sin cebolla» o «Sin hielo» para elegirlas en un toque desde la comanda."
         : "Los atajos de nota registrados para las comandas aparecerán aquí."
       }
       action={
        canManage ? (
         <Button icon="plus" onClick={() => onDraftChange(emptyDraft)}>
          Nuevo atajo
         </Button>
        ) : undefined
       }
      />
     )
    ) : (
     <>
      <DataTable label="Listado de atajos de nota" containerClassName="hover-scroll">
       <thead>
        <tr>
         <th>Atajo</th>
         <th>Aplica a</th>
         <th>Orden</th>
         <th>Estado</th>
         {canManage && <th>Acciones</th>}
        </tr>
       </thead>
       <tbody>
        {pageItems.map((item, index) => (
         <tr className={index % 2 ? "alternate" : ""} key={item.id}>
          <td>
           <span className={`row-icon r${index % 3}`}>
            <Icon name={scopeIcons[item.scope] ?? "note"} size={18} />
           </span>
           <b>{item.label}</b>
          </td>
          <td>
           <Tag icon={scopeIcons[item.scope] ?? "note"}>
            {scopeLabels[item.scope] ?? item.scope}
           </Tag>
          </td>
          <td>{item.sortOrder}</td>
          <td>
           <Status active={item.active}>{item.active ? "Activo" : "Inactivo"}</Status>
          </td>
          {canManage && (
           <td>
            <div className="table-actions">
             <RowActionButton
              action="edit"
              label={`Editar ${item.label}`}
              onClick={() =>
               onDraftChange({
                id: item.id,
                label: item.label,
                scope: item.scope,
                sortOrder: item.sortOrder,
                active: item.active,
               })
              }
             />
             <RowActionButton
              action={item.active ? "deactivate" : "activate"}
              stateLabel={`Estado de ${item.label}`}
              disabled={toggleActive.isPending}
              onClick={() => toggleActive.mutate(item)}
             />
             <RowActionButton
              action="remove"
              label={`Eliminar ${item.label}`}
              disabled={remove.isPending}
              onClick={() => setDeleteTarget(item)}
             />
            </div>
           </td>
          )}
         </tr>
        ))}
       </tbody>
      </DataTable>
      <Pagination
       page={safePage}
       size={pageSize}
       total={filtered.length}
       onPage={setPage}
       onSize={(nextSize) => {
        setPageSize(nextSize);
        setPage(1);
       }}
      />
     </>
    )}
   </section>

   {canManage && draft && (
    <NoteShortcutDialog
     draft={draft}
     scopeOptions={scopeOptions}
     busy={save.isPending}
     onClose={() => onDraftChange(null)}
     onSave={(next) => save.mutate(next)}
    />
   )}

   <ConfirmDialog
    open={canManage && Boolean(deleteTarget)}
    tone="danger"
    title="Eliminar atajo"
    description={
     <>
      ¿Deseas eliminar el atajo <strong>“{deleteTarget?.label ?? ""}”</strong>? Los pedidos ya registrados conservan su nota.
     </>
    }
    confirmLabel="Eliminar"
    pending={remove.isPending}
    onCancel={() => setDeleteTarget(null)}
    onConfirm={() => canManage && deleteTarget && remove.mutate(deleteTarget.id)}
   />
  </>
 );
}

function NoteShortcutDialog({
 draft,
 scopeOptions,
 busy,
 onClose,
 onSave,
}: {
 draft: NoteShortcutDraft;
 scopeOptions: NoteShortcutScopeOption[];
 busy: boolean;
 onClose: () => void;
 onSave: (draft: NoteShortcutDraft) => void;
}) {
 const [label, setLabel] = useState(draft.label);
 const [scope, setScope] = useState<NoteShortcutScope>(draft.scope);
 const [sortOrder, setSortOrder] = useState(String(draft.sortOrder));
 const [attempted, setAttempted] = useState(false);

 const clean = cleanShortcutLabel(label);
 const hasComma = clean.includes(",");
 const labelError =
  attempted && (clean.length < 2 || clean.length > 40 || hasComma)
   ? hasComma
     ? "No uses comas en el texto del atajo."
     : "Ingresa entre 2 y 40 caracteres."
   : undefined;
 const parsedOrder = Number(sortOrder || 0);
 const orderError =
  attempted && (!Number.isInteger(parsedOrder) || parsedOrder < 0)
   ? "Ingresa un número entero mayor o igual a 0."
   : undefined;

 function handleSubmit(event: React.FormEvent) {
  event.preventDefault();
  setAttempted(true);
  if (clean.length < 2 || clean.length > 40 || hasComma || !Number.isInteger(parsedOrder) || parsedOrder < 0) {
   return;
  }
  onSave({...draft, label: clean, scope, sortOrder: parsedOrder});
 }

 const dirty =
  clean !== draft.label || scope !== draft.scope || Number(sortOrder || 0) !== draft.sortOrder;

 return (
  <Modal
   title={draft.id ? "Editar atajo de nota" : "Nuevo atajo de nota"}
   size="sm"
   onClose={onClose}
   dirty={dirty}
   busy={busy}
  >
   <ModalForm onSubmit={handleSubmit} noValidate>
    <ModalBody>
     <div className="form-grid">
      <FormField className="span-2" label="Texto del atajo" error={labelError}>
       <Input
        autoFocus
        maxLength={40}
        value={label}
        disabled={busy}
        aria-invalid={Boolean(labelError)}
        placeholder="Ej. Sin ají, Con limón, Sin hielo"
        onChange={(event) => setLabel(event.target.value)}
       />
      </FormField>

      {scopeOptions.length > 0 && (
       <FormField className="span-2" label="Aplica a">
        <ChoiceGroup
         name="note-shortcut-scope"
         label="Aplica a"
         value={scope}
         disabled={busy}
         onChange={(event) => setScope(event.target.value as NoteShortcutScope)}
         options={scopeOptions.map((option) => ({
          value: option.value,
          label: option.label,
          icon: scopeIcons[option.value] ?? "note",
         }))}
        />
       </FormField>
      )}

      <FormField
       className="span-2"
       label="Orden"
       help="Menor número aparece primero en los chips de la comanda."
       error={orderError}
      >
       <Input
        type="number"
        min="0"
        step="1"
        inputMode="numeric"
        value={sortOrder}
        disabled={busy}
        aria-invalid={Boolean(orderError)}
        onChange={(event) => setSortOrder(event.target.value)}
       />
      </FormField>
     </div>
    </ModalBody>
    <ModalFooter>
     <ModalCancel />
     <Button type="submit" icon="check" disabled={busy} loading={busy}>
      {busy ? "Guardando…" : "Guardar"}
     </Button>
    </ModalFooter>
   </ModalForm>
  </Modal>
 );
}

function ShortcutTableSkeleton({columns}: {columns: number}) {
 const gridTemplateColumns = `2.2fr repeat(${columns - 1},1fr)`;
 return (
  <div className="table-skeleton" aria-label="Cargando atajos de nota">
   <div className="sk-head" style={{gridTemplateColumns}}>
    {Array.from({length: columns}).map((_, index) => (
     <i key={index} />
    ))}
   </div>
   {Array.from({length: 5}).map((_, row) => (
    <div className="sk-row" style={{gridTemplateColumns}} key={row}>
     <div className="sk-name">
      <span />
      <b />
     </div>
     {Array.from({length: columns - 1}).map((_, cell) => (
      <i key={cell} />
     ))}
    </div>
   ))}
  </div>
 );
}
