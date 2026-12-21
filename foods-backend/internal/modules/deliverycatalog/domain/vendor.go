package domain

type VendorCredentials struct {
	Account string `json:"account"`
	Secret  string `json:"secret"`
	Store   string `json:"store,omitempty"`
}

type VendorCheck struct {
	State      string `json:"state"`
	HTTPStatus int    `json:"httpStatus,omitempty"`
}
