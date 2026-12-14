import type { PayableItem } from "@/modules/operations/pos";

export type BenefitGroup = {
  id: string;
  name: string;
  description: string;
  percentage: string;
  active: boolean;
  version: string;
};

export type BenefitMember = {
  id: string;
  kind: "staff" | "supplier";
  subjectId: string;
  name: string;
  document: string;
  groupId: string;
  groupName: string;
  percentage: string;
  active: boolean;
  groupVersion?: string;
};

export type ExternalBeneficiary = {
  id: string;
  name: string;
  taxId: string;
  email: string;
  phone: string;
  active: boolean;
  groupId: string;
  groupName: string;
};

export type BenefitLine = {
  orderItemId: string;
  name: string;
  qty: string;
  unitPrice: string;
  amount: string;
  cost: string | null;
};

export type AppliedBenefit = {
  id: string;
  kind: "discount" | "courtesy";
  groupName: string;
  beneficiaryName: string;
  percentage: string;
  amount: string;
  reason: string;
  notes: string;
  credentialVerified?: boolean;
  createdBy: string;
  authorizedBy?: string;
  createdAt: string;
  voided: boolean;
  voidedBy?: string;
  voidedAt?: string;
  voidReason?: string;
  lines: BenefitLine[];
};

export type BenefitWorkspace = {
  groups: BenefitGroup[];
  members: BenefitMember[];
  subjects: BenefitMember[];
  externals?: ExternalBeneficiary[];
  reasons: { id: string; name: string }[];
  history: {
    action: string;
    name: string;
    actor: string;
    createdAt: string;
    before: unknown;
    after: unknown;
  }[];
};

export type BenefitInput = {
  expectedTotal?: string;
  groupVersion?: string;
  kind: "discount" | "courtesy";
  memberId: string;
  version: string;
  all: boolean;
  items: { orderItemId: string; qty: string }[];
  reasonId: string;
  notes: string;
  credentialVerified: boolean;
  shiftId?: string;
  supervisor?: { email: string; password: string };
};

export type BenefitPreview = {
  amount: string;
  total: string;
  version: string;
  requiresAuthorization?: boolean;
  lines: BenefitLine[];
  payableItems: PayableItem[];
  itemPaymentIssue?: string;
};

export type BenefitDraft = { input: BenefitInput; preview: BenefitPreview; memberKind: BenefitMember["kind"] };

export type BenefitReportEntry = {
  id: string;
  orderId: string;
  orderCode: string;
  locationName?: string;
  kind: string;
  group: string;
  beneficiary: string;
  beneficiaryKind?: string;
  cashier: string;
  reason: string;
  notes?: string;
  credentialVerified?: boolean;
  amount: string;
  cost: string;
  unknownCostLines: number;
  createdAt: string;
  authorizedBy?: string;
  voided: boolean;
  voidedBy?: string;
  voidedAt?: string;
  voidReason: string;
  items: BenefitLine[];
};

export type BenefitReport = {
  discounts: string;
  courtesies: string;
  knownCourtesyCost: string;
  unknownCostLines: number;
  voidedCount?: number;
  voidedAmount?: string;
  byGroup?: { group: string; kind: string; count: number; amount: string; cost: string }[];
  byBeneficiary?: { beneficiary: string; kind: string; group: string; count: number; amount: string }[];
  byCashier?: { cashier: string; count: number; discounts: string; courtesies: string; cost: string }[];
  byLocation?: { locationId: string; locationName: string; discounts: string; courtesies: string; cost: string }[];
  byDay?: { day: string; discounts: string; courtesies: string; cost: string }[];
  topCourtesyProducts?: { name: string; qty: string; amount: string; cost: string }[];
  topReasons?: { reason: string; count: number; amount: string; cost: string }[];
  entries: BenefitReportEntry[];
};

export type BenefitMemberChange = {
  kind: "staff" | "external";
  subjectId: string;
  active: boolean;
  expectedGroupId: string;
  expectedActive: boolean;
};
