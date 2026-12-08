export {CatalogManager} from "./products/presentation/catalog-manager";
export {CategoryDialog} from "./products/presentation/category-dialog";
export {saveCategory} from "./products/infrastructure/products-api";
export type {Category,CategoryDraft} from "./products/domain/types";
export {ProductAvailabilityManager} from "./availability/presentation/product-availability-manager";
export {CombosPage} from "./combos/presentation/combos-page";

export {RecipesPage} from "./recipes/presentation/recipes-page";
export {PreparationsPage} from "./preparations/presentation/preparations-page";
export {listNoteShortcuts,createNoteShortcut} from "./products/infrastructure/note-shortcuts-api";
export {defaultScopeForDestination,hasNoteShortcut,normalizeShortcutText,shortcutsForDestination,splitNoteSegments,suggestNewShortcut,toggleNoteShortcut} from "./products/domain/note-shortcuts";
export type {NoteShortcut,NoteShortcutScope,NoteShortcutScopeOption} from "./products/domain/note-shortcuts";
