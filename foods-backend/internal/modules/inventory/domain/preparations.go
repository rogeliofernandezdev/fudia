package domain

import "time"

const (
	RecipeConsumptionOnSale = "on_sale"
	RecipeConsumptionBatch  = "batch"

	KitchenBatchOpen   = "open"
	KitchenBatchClosed = "closed"
	KitchenBatchVoided = "voided"
)

type KitchenBatchRecipeOption struct {
	ProductID          string  `json:"productId"`
	ProductName        string  `json:"productName"`
	CategoryName       string  `json:"categoryName"`
	RecipeID           string  `json:"recipeId"`
	YieldQuantity      string  `json:"yieldQuantity"`
	IngredientsCount   int     `json:"ingredientsCount"`
	MaxPreparable      int     `json:"maxPreparable"`
	LimitingIngredient string  `json:"limitingIngredient"`
	EstimatedUnitCost  string  `json:"estimatedUnitCost"`
	OpenRemaining      int     `json:"openRemaining"`
	OpenBatchesCount   int     `json:"openBatchesCount"`
}

type KitchenBatchView struct {
	ID                  string     `json:"id"`
	ProductID           string     `json:"productId"`
	ProductName         string     `json:"productName"`
	RecipeID            string     `json:"recipeId"`
	BusinessDate        string     `json:"businessDate"`
	PreparedPortions    int        `json:"preparedPortions"`
	SoldPortions        int        `json:"soldPortions"`
	WastePortions       int        `json:"wastePortions"`
	StaffPortions       int        `json:"staffPortions"`
	CarriedOverPortions int        `json:"carriedOverPortions"`
	RemainingPortions   int        `json:"remainingPortions"`
	TotalCost           string     `json:"totalCost"`
	UnitCost            string     `json:"unitCost"`
	WasteValue          string     `json:"wasteValue"`
	StaffValue          string     `json:"staffValue"`
	Status              string     `json:"status"`
	SourceBatchID       *string    `json:"sourceBatchId"`
	Note                string     `json:"note"`
	CloseNote           string     `json:"closeNote"`
	CreatedByName       string     `json:"createdByName"`
	ClosedByName        string     `json:"closedByName"`
	VoidedByName        string     `json:"voidedByName"`
	CreatedAt           time.Time  `json:"createdAt"`
	ClosedAt            *time.Time `json:"closedAt"`
	VoidedAt            *time.Time `json:"voidedAt"`
	IsPreviousDay       bool       `json:"isPreviousDay"`
}

type KitchenBatchSummary struct {
	OpenBatches              int    `json:"openBatches"`
	OpenRemainingPortions    int    `json:"openRemainingPortions"`
	PendingPreviousDaysCount int    `json:"pendingPreviousDaysCount"`
	WastePortions            int    `json:"wastePortions"`
	WasteValue               string `json:"wasteValue"`
	StaffPortions            int    `json:"staffPortions"`
	StaffValue               string `json:"staffValue"`
	BusinessDate             string `json:"businessDate"`
}

type KitchenBatchCreateInput struct {
	ProductID string `json:"productId"`
	Portions  int    `json:"portions"`
	Note      string `json:"note"`
}

type KitchenBatchCloseInput struct {
	WastePortions     int    `json:"wastePortions"`
	StaffPortions     int    `json:"staffPortions"`
	CarryOverPortions int    `json:"carryOverPortions"`
	Note              string `json:"note"`
}

type KitchenBatchLock struct {
	ID                  string
	ProductID           string
	ProductName         string
	RecipeID            string
	BusinessDate        string
	PreparedPortions    int
	SoldPortions        int
	WastePortions       int
	StaffPortions       int
	CarriedOverPortions int
	RemainingPortions   int
	UnitCost            float64
	TotalCost           float64
	Status              string
	SourceBatchID       *string
}

type BatchOrderAllocation struct {
	BatchID  string
	Quantity int
	UnitCost float64
}
