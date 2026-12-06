package domain

// AttentionLabel belongs to the API; clients do not maintain a priority catalog.
func AttentionLabel(reason, status, channel string) string {
	switch reason {
	case "overdue":
		return "Preparación atrasada"
	case "ready":
		if channel == "delivery" {
			return "Por despachar"
		}
		return "Por entregar"
	case "new":
		return "Por confirmar"
	default:
		if status == "preparando" {
			return "En preparación"
		}
		return "Por preparar"
	}
}
