import type {TipReport,TipClosingDraft} from "../../tips";
import type {BenefitLine} from "@/modules/benefits";
export type CashReportBenefit={id:string;orderCode:string;kind:"discount"|"courtesy";groupName:string;beneficiaryName:string;percentage:string;amount:string;knownCost:string;unknownCostLines:number;reason:string;notes:string;createdBy:string;authorizedBy:string;createdAt:string;voided:boolean;voidReason:string;lines:BenefitLine[]};
export type CashBenefitReport={discounts:string;courtesies:string;knownCourtesyCost:string;unknownCostLines:number;entries:CashReportBenefit[]};
export type CashShiftStatus="open"|"closed";
export type CashReportSale={id:string;orderCode:string;customer:string;name:string;details:string;quantity:string;unitPrice:string;total:string;createdAt:string;waiterName:string};
export type CashReportPayment={id:string;orderCode:string;methodName:string;amount:string;reference:string;createdByName:string;createdAt:string};
export type CashShiftReport={
 benefits?:CashBenefitReport;
 personnelPayments?:{employeeName:string;concept:string;method:string;amount:string;actor:string;at:string;affectsCash:boolean}[];
 version:1;persisted:boolean;generatedAt:string;organizationName:string;locationName:string;
 timezone:string;country:string;currency:string;currencySymbol:string;currencyPosition:"before"|"after";currencyDecimals:number;
 shift:CashShift;sales:CashReportSale[];payments:CashReportPayment[];refunds:CashReportPayment[];
 methods:{name:string;amount:string}[];counts:{denomination:string;quantity:number;total:string}[];
 collectedAmount:string;refundedAmount:string;netCollectedAmount:string;
 tips?:TipReport;
};
export type CashMovementType="income"|"expense";

export type CashMovement={
  id:string;
  movementType:CashMovementType;
  sourceType:"manual"|"cash_sale"|"cash_refund"|"cash_pull"|"transfer_in"|"transfer_out"|"deposit"|"adjustment"|"cash_tip"|"tip_payout"|"expense"|"expense_void"|"reservation_deposit"|"reservation_deposit_refund";
  sourceId:string|null;
  amount:string;
  reason:string;
  note:string;
  createdByName:string;
  createdAt:string;
};

export type CashShift={
  id:string;
  code:string;
  cashRegisterId:string;
  cashRegisterName:string;
  blindClose:boolean;
  expectedVisible:boolean;
  /** False for occupancy-only projections of another cashier's register. */
  detailsVisible?:boolean;
  status:CashShiftStatus;
  openingAmount:string;
  incomeAmount:string;
  expenseAmount:string;
  expectedAmount:string;
  closingExpectedAmount:string|null;
  closingCountedAmount:string|null;
  varianceAmount:string|null;
  openingNote:string;
  closingNote:string;
  openedById?:string;
  openedByName:string;
  closedByName:string;
  activeUserNames:string[];
  businessDate:string;
  openedAt:string;
  closedAt:string|null;
  movementCount:number;
  /** Cobrado en el turno por medios que no entran al cajón (Yape, tarjeta…), neto de reversos. Ausente si el esperado está oculto. */
  otherMethods?:{name:string;amount:string}[];
  /** Efectivo esperado + otros medios. Ausente si el esperado está oculto. */
  totalAmount?:string;
  movements?:CashMovement[];
};

export type CashRegister={
  id:string;
  code:string;
  name:string;
  active:boolean;
  blindClose:boolean;
  openShift:CashShift|null;
};

export type CashShiftList={
  items:CashShift[];
  total:number;
  page:number;
  pageSize:number;
};

export type CashRegisterDraft={
  name:string;
  blindClose:boolean;
};

export type OpenCashShiftDraft={
  openingAmount:string;
  note:string;
};

export type CashMovementDraft={
  movementType:CashMovementType;
  amount:string;
  reason:string;
  note:string;
  /** Con el módulo `costos`, el egreso del turno es un gasto con categoría. */
  categoryId:string;
};
export type CashExpenseCategory={id:string;name:string};

export type CashCountLine={
  denomination:string;
  quantity:string;
};

export type CloseCashShiftDraft={
  tipPayout?:TipClosingDraft;
  countedAmount:string;
  note:string;
  counts:CashCountLine[];
};

export type CashShiftUser={
  userId:string;
  name:string;
  assignedAt:string;
};

export type CashUserOption={
  id:string;
  name:string;
  assignedShiftId:string|null;
};

export type CashOperationType="cash_pull"|"deposit"|"transfer";

export type CashOperationDraft={
  operationType:CashOperationType;
  targetShiftId:string;
  amount:string;
  reason:string;
  note:string;
};

export type CashOperation={
  id:string;
  operationType:CashOperationType;
  amount:string;
  reason:string;
  note:string;
  createdAt:string;
};
