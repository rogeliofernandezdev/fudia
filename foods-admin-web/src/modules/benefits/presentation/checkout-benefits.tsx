"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/design-system";
import { useMoney, useSession } from "@/providers";
import type { POSOrderDetail } from "@/modules/operations/pos";
import type { BenefitDraft } from "../domain/types";
import { BenefitDialog } from "./benefit-dialog";
import "./benefits.css";

export function CheckoutBenefits({
  data,
  draft,
  needsReview,
  onDraftChange,
  onVoided,
}: {
  data: POSOrderDetail;
  draft?: BenefitDraft;
  needsReview: boolean;
  onDraftChange: (draft: BenefitDraft | undefined) => void;
  onVoided: (next: POSOrderDetail) => void;
}) {
  const [open, setOpen] = useState(false);
  const { can, cashCollection } = useSession();
  const money = useMoney();
  const temporaryCollector = cashCollection && !can("cash.manage");
  const canDiscount = can("benefits.discount") || temporaryCollector;
  const canCourtesy = can("benefits.courtesy") || temporaryCollector;
  if (!canDiscount && !canCourtesy && !data.benefits?.length) return null;

  const preview = needsReview ? undefined : draft?.preview;
  const draftAmount = Number(preview?.amount ?? 0);
  const discountTotal = Number(data.order.discountTotal ?? 0) + (draft?.input.kind === "discount" ? draftAmount : 0);
  const courtesyTotal = Number(data.order.courtesyTotal ?? 0) + (draft?.input.kind === "courtesy" ? draftAmount : 0);
  const totalSavings = discountTotal + courtesyTotal;
  const activeBenefits = (data.benefits ?? []).filter((b) => !b.voided);
  const hasBenefit = Boolean(draft) || totalSavings > 0 || activeBenefits.length > 0;
  const label =
    discountTotal > 0 && courtesyTotal === 0
      ? "Descuento"
      : courtesyTotal > 0 && discountTotal === 0
        ? "Cortesía"
        : "Beneficios";
  const savings = totalSavings > 0 ? money(totalSavings) : undefined;

  return (
    <>
      <button
        type="button"
        className={`benefit-trigger${hasBenefit ? " is-active" : ""}`}
        aria-label={hasBenefit ? `Editar ${label.toLowerCase()}${savings ? `, ahorro de ${savings}` : ""}` : "Elegir beneficios"}
        aria-haspopup="dialog"
        title={draft && !needsReview ? "Se confirma al cobrar" : undefined}
        onClick={() => setOpen(true)}
      >
        <span className="benefit-trigger-label">{label}</span>
        <span className="benefit-trigger-end">
          {savings ? <strong className="benefit-trigger-amount">−{savings}</strong> : <span>{hasBenefit ? "Editar" : "Elegir"}</span>}
          <Icon name="chevron" size={14} />
        </span>
      </button>

      {open &&
        createPortal(
          <BenefitDialog
            data={data}
            draft={draft}
            onDraftChange={onDraftChange}
            onVoided={onVoided}
            close={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}
