package application

import (
	"context"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type VendorProbe interface {
	Check(context.Context, domain.VendorCredentials) domain.VendorCheck
}

func (s *Service) WithVendorProbes(probes map[string]VendorProbe) *Service {
	s.vendorProbes = probes
	return s
}

func (s *Service) CheckVendor(ctx context.Context, adapter string, in domain.VendorCredentials) (domain.VendorCheck, error) {
	probe, ok := s.vendorProbes[adapter]
	if !ok {
		return domain.VendorCheck{}, apperror.New(apperror.NotFound, "integration_adapter_unknown", "El adaptador no está disponible.")
	}
	if strings.TrimSpace(in.Account) == "" || len(in.Account) > 200 || in.Secret == "" || len(in.Secret) > 512 || !validOptionalReference(in.Store) {
		return domain.VendorCheck{}, apperror.New(apperror.Invalid, "invalid_vendor_credentials", "Revisa las credenciales y el identificador del comercio.")
	}
	return probe.Check(ctx, in), nil
}
