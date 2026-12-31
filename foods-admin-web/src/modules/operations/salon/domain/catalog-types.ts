export type CatalogProduct={
 id:string;
 name:string;
 description?:string;
 allergens?:string[];
 price:string;
 categoryId:string|null;
 categoryName?:string|null;
 imageUrl:string|null;
 availabilityStatus?:"available"|"low"|"sold_out"|"unavailable";
 availabilitySource?:"always"|"portions"|"inventory"|"recipe"|"manual_override"|"schedule"|"combo_components"|"batch";
 quantityControl?:"none"|"portions"|"inventory";
 portionQuantity?:number|null;
 soldQuantity?:number;
 remaining?:number|null;
 inventoryUnit?:string|null;
 note?:string;
 /** El plato pide opciones al tomarlo (término, acompañamiento, adicionales). */
 hasModifiers?:boolean;
 /** Destino de atención del producto (cocina, barra o entrega directa). */
 serviceDestination?:"kitchen"|"bar"|"direct";
 hasRecipe?:boolean;
 recipeMaxPortions?:number|null;
 recipeLimitingIngredient?:string|null;
 batchMode?:boolean;
 batchRemaining?:number|null;
 prepMinutes?:number|null;
 featured?:boolean;
 availableFrom?:string|null;
 availableUntil?:string|null;
 availableDays?:number[]|null;
 availableUntilTime?:string|null;
};
/** Opción elegida de un plato simple; el recargo se suma al precio del plato. */
export type ModifierSelection={groupId:string;groupName:string;optionId:string;name:string;surcharge:number};
export type ProductModifierOption={id:string;name:string;surcharge:string};
export type ProductModifierGroup={id:string;name:string;required:boolean;minSelections:number;maxSelections:number;options:ProductModifierOption[]};
export type ProductModifierConfig={productId:string;groups:ProductModifierGroup[]};
export type ConfiguredProduct={productId:string;name:string;unitPrice:number;modifiers:ModifierSelection[];imageUrl?:string|null};
export type ComboSelection={groupId:string;groupName:string;productId:string;name:string;quantity?:number;surcharge:number};
export type ConfiguredCombo={productId:string;name:string;unitPrice:number;selections:ComboSelection[];imageUrl?:string|null;availability?:ComboDetail};
export type ProductList={items:CatalogProduct[];total:number};
export type ComboSummary={id:string;name:string;description:string;price:string;imageUrl:string|null;groupCount:number;optionCount:number};
export type ComboList={items:ComboSummary[];total:number};
export type ComboOption={productId:string;name:string;surcharge:string;quantity?:number;available:boolean;remaining?:number|null;quotaRemaining?:number|null};
export type ComboGroup={id:string;name:string;required:boolean;minSelections:number;maxSelections:number;options:ComboOption[]};
export type ComboDetail={
 id:string;
 name:string;
 description:string;
 price:string;
 imageUrl:string|null;
 availableFrom?:string|null;
 availableUntil?:string|null;
 availableDays?:number[]|null;
 availableUntilTime?:string|null;
 groups:ComboGroup[];
};
