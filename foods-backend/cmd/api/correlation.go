package main

import (
	"net/http"

	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
)

// requestIdentifiers accepts a caller's X-Request-ID and X-Correlation-ID only
// when they are short, plain identifiers; otherwise the request gets a new
// UUID. Without X-Correlation-ID the request ID also correlates the hop.
func requestIdentifiers(header http.Header) (requestID, correlationID string) {
	requestID = observability.ExternalID(header.Get("X-Request-ID"))
	if requestID == "" {
		requestID = httpapi.NewCorrelationID()
	}
	correlationID = observability.ExternalID(header.Get("X-Correlation-ID"))
	if correlationID == "" {
		correlationID = requestID
	}
	return requestID, correlationID
}
