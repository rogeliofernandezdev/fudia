package contracts

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// ProductPhotos lets other modules show catalogue photos (for example, the
// dashboard's best sellers) without owning image storage or signing. It
// returns readable URLs by product id; products without a photo are absent.
type ProductPhotos interface {
	ProductPhotos(context.Context, requestscope.Scope, []string) (map[string]string, error)
}
