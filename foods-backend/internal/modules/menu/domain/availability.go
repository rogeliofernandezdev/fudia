package domain

// AvailabilityItem incluye descripción y alérgenos para la ficha del plato en la carta de la comanda.
type AvailabilityItem struct {
	ImageView
	ProductID       string   `json:"productId"`
	Name            string   `json:"name"`
	Description     string   `json:"description"`
	Allergens       []string `json:"allergens"`
	Price           string   `json:"price"`
	CategoryID      *string  `json:"categoryId"`
	CategoryName    *string  `json:"categoryName"`
	ImageURL        *string  `json:"imageUrl"`
	QuantityControl string   `json:"quantityControl"`
	Status          string   `json:"status"`
	Source          string   `json:"source"`
	ManualStatus    string   `json:"manualStatus"`
	PortionQuantity *int     `json:"portionQuantity"`
	SoldQuantity    int      `json:"soldQuantity"`
	Remaining       *float64 `json:"remaining"`
	InventoryUnit   *string  `json:"inventoryUnit"`
	Note            string   `json:"note"`
	BusinessDate    string   `json:"businessDate"`
	// HasModifiers: el plato pide opciones al tomarlo (término, acompañamiento…).
	HasModifiers bool `json:"hasModifiers"`
	// ServiceDestination indica si el producto va a cocina, barra o entrega directa.
	ServiceDestination string `json:"serviceDestination,omitempty"`
	// HasRecipe indica si el plato tiene una receta activa cuando el plan habilita Recetas.
	HasRecipe bool `json:"hasRecipe"`
	// RecipeMaxPortions indica cuántas porciones enteras alcanzan con las existencias actuales del local.
	RecipeMaxPortions *int `json:"recipeMaxPortions"`
	// RecipeLimitingIngredient nombra el insumo con menor capacidad cuando aplica receta.
	RecipeLimitingIngredient *string `json:"recipeLimitingIngredient"`
	// BatchMode indica que el plato se prepara por lotes en cocina y sus porciones salen de lotes abiertos.
	BatchMode      bool `json:"batchMode"`
	BatchRemaining *int `json:"batchRemaining"`
	// PrepMinutes, Featured y ventana de venta enriquecen el detalle del plato en comanda sin consultas adicionales.
	PrepMinutes        *int    `json:"prepMinutes,omitempty"`
	Featured           bool    `json:"featured,omitempty"`
	AvailableFrom      *string `json:"availableFrom,omitempty"`
	AvailableUntil     *string `json:"availableUntil,omitempty"`
	AvailableDays      []int   `json:"availableDays,omitempty"`
	AvailableUntilTime *string `json:"availableUntilTime,omitempty"`
}
type AvailabilityInput struct {
	Status          string `json:"status"`
	PortionQuantity *int   `json:"portionQuantity"`
	Note            string `json:"note"`
	// ReasonCode es un motivo de un toque del catálogo; Reason es el detalle, obligatorio solo con «other».
	ReasonCode string `json:"reasonCode"`
	Reason     string `json:"reason"`
}

// AvailabilityReasonOption es un motivo de un toque. El catálogo es cerrado y lo entrega el API.
type AvailabilityReasonOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Motivos para agotar hoy y para ajustar el cupo. Reactivar no exige motivo.
var (
	AvailabilitySoldOutReasons = []AvailabilityReasonOption{{"sold_out", "Se acabó"}, {"no_supplies", "Sin insumos"}, {"quality", "Calidad o merma"}, {"other", "Otro"}}
	AvailabilityQuotaReasons   = []AvailabilityReasonOption{{"extra_production", "Producción adicional"}, {"count_fix", "Corrección de conteo"}, {"other", "Otro"}}
)

// ResolveAvailabilityReason valida el motivo elegido y devuelve el código y el texto que guarda el historial:
// la etiqueta del motivo o, con «other», el detalle escrito. Un cliente anterior que solo envía texto
// se interpreta como «other».
func ResolveAvailabilityReason(options []AvailabilityReasonOption, code, detail string) (string, string, string) {
	if code == "" && detail != "" {
		code = "other"
	}
	for _, option := range options {
		if option.Value != code {
			continue
		}
		if code != "other" {
			return code, option.Label, ""
		}
		if detail == "" || len([]rune(detail)) > 240 {
			return "", "", "Detalla el motivo, de hasta 240 caracteres."
		}
		return code, detail, ""
	}
	return "", "", "Selecciona el motivo del cambio."
}

type AvailabilityHistoryItem struct {
	ID                      string  `json:"id"`
	CreatedAt               string  `json:"createdAt"`
	BusinessDate            *string `json:"businessDate"`
	UserID                  *string `json:"userId"`
	UserName                string  `json:"userName"`
	Reason                  *string `json:"reason"`
	PreviousPortionQuantity *int    `json:"previousPortionQuantity"`
	PortionQuantity         *int    `json:"portionQuantity"`
	SoldQuantity            *int    `json:"soldQuantity"`
	PreviousManualStatus    *string `json:"previousManualStatus"`
	ManualStatus            *string `json:"manualStatus"`
}
type AvailabilitySnapshot struct {
	Item                            AvailabilityItem
	ManualStatus                    string
	ScheduleAvailable, IsCombo      bool
	InventoryQuantity, MinimumStock float64
	HasRecipe                       bool
	RecipeCapacity                  *RecipeCapacity
	BatchMode                       bool
	BatchRemaining                  int
	DailyOrderSold                  int
}

func ResolveAvailability(raw AvailabilitySnapshot, day string) AvailabilityItem {
	item := raw.Item
	item.BusinessDate = day
	if raw.BatchMode || item.QuantityControl != "portions" {
		item.SoldQuantity = raw.DailyOrderSold
	}
	if raw.ManualStatus == "low" {
		raw.ManualStatus = "available"
	}
	item.ManualStatus = raw.ManualStatus
	item.HasRecipe = raw.HasRecipe || raw.BatchMode
	item.BatchMode = raw.BatchMode
	if raw.BatchMode {
		rem := raw.BatchRemaining
		item.BatchRemaining = &rem
	}
	if raw.RecipeCapacity != nil {
		maxPortions := raw.RecipeCapacity.MaxPortions
		item.RecipeMaxPortions = &maxPortions
		if raw.RecipeCapacity.LimitingIngredient != "" {
			limiting := raw.RecipeCapacity.LimitingIngredient
			item.RecipeLimitingIngredient = &limiting
		}
	}
	item.Status, item.Source = "available", "always"

	if raw.ManualStatus == "sold_out" {
		item.Status, item.Source = "sold_out", "manual_override"
	} else if !raw.ScheduleAvailable {
		item.Status, item.Source = "unavailable", "schedule"
	} else if raw.BatchMode {
		item.Source = "batch"
		remaining := float64(raw.BatchRemaining)
		if remaining < 0 {
			remaining = 0
		}
		item.Remaining = &remaining
		if remaining <= 0 {
			item.Status = "sold_out"
		} else if remaining <= 3 {
			item.Status = "low"
		}
	} else {
		switch item.QuantityControl {
		case "none":
			if raw.RecipeCapacity != nil {
				item.Source = "recipe"
				remaining := float64(raw.RecipeCapacity.MaxPortions)
				item.Remaining = &remaining
				if remaining <= 0 {
					item.Status = "sold_out"
				} else if remaining <= 3 {
					item.Status = "low"
				}
			}
		case "portions":
			item.Source = "portions"
			remaining := 0.0
			if item.PortionQuantity != nil {
				remaining = float64(*item.PortionQuantity - item.SoldQuantity)
				if remaining < 0 {
					remaining = 0
				}
			}
			if item.PortionQuantity == nil || remaining <= 0 {
				item.Remaining = &remaining
				item.Status = "sold_out"
			} else if raw.RecipeCapacity != nil && float64(raw.RecipeCapacity.MaxPortions) < remaining {
				recipeRemaining := float64(raw.RecipeCapacity.MaxPortions)
				item.Source = "recipe"
				item.Remaining = &recipeRemaining
				if recipeRemaining <= 0 {
					item.Status = "sold_out"
				} else if recipeRemaining <= 3 {
					item.Status = "low"
				}
			} else {
				item.Remaining = &remaining
				if remaining <= 3 {
					item.Status = "low"
				}
			}
		case "inventory":
			item.Source = "inventory"
			remaining := raw.InventoryQuantity
			item.Remaining = &remaining
			if raw.InventoryQuantity <= 0 {
				item.Status = "sold_out"
			} else if (raw.MinimumStock > 0 && raw.InventoryQuantity <= raw.MinimumStock) || raw.InventoryQuantity <= 3 {
				item.Status = "low"
			}
		}
	}

	return item
}
