export type FiscalDocument = {
  country: string;
  documentType: string;
  documentNumber: string;
};

export type Classification = {
  id: string;
  name: string;
  description: string;
  active: boolean;
  system: boolean;
  version: string;
  companyCount?: number;
};

export type ProfileStatus = "active" | "inactive" | "pending";

export type ExternalCompany = FiscalDocument & {
  id: string;
  name: string;
  tradeName: string;
  email?: string;
  phone?: string;
  active: boolean;
  version: string;
  types: Classification[];
  supplierStatus?: ProfileStatus;
  supplierId?: string;
  deliveryStatus?: ProfileStatus;
  needsReview?: boolean;
};

export type Country = { code: string; name: string; documentType: string };

export type ExternalCompanyPage = {
  items: ExternalCompany[];
  types: Classification[];
  countries: Country[];
  defaultCountry: string;
  total: number;
};

export type CompanyDraft = Pick<FiscalDocument, "documentNumber"> & {
  name: string;
  tradeName: string;
  email: string;
  phone: string;
  typeIds?: string[];
  version?: string;
};

export type ClassificationDraft = Pick<Classification, "name" | "description" | "active"> & {
  version?: string;
};
