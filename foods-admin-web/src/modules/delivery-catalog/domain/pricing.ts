const decimalPattern = /^\d{1,10}(?:\.\d{1,2})?$/;

export function normalizePriceInput(raw: string): string {
  return raw.trim().replace(",", ".");
}

export function priceToCents(raw: string): number | null {
  const normalized = normalizePriceInput(raw);
  if (!decimalPattern.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const units = Number.parseInt(whole, 10);
  const cents = Number.parseInt((fraction + "00").slice(0, 2), 10);
  if (!Number.isSafeInteger(units) || !Number.isSafeInteger(cents)) return null;
  return units * 100 + cents;
}

export function formatCanonicalPrice(raw: string): string | null {
  const cents = priceToCents(raw);
  if (cents === null) return null;
  const units = Math.floor(cents / 100);
  const remainder = cents % 100;
  return `${units}.${String(remainder).padStart(2, "0")}`;
}

export function validateDeliveryPrice(
  raw: string,
  priceStepCents: number,
  providerName: string,
  currencySymbol: string,
): { normalized: string | null; error?: string } {
  const normalized = normalizePriceInput(raw);
  if (!normalized) {
    return { normalized: null, error: `Ingresa el precio para ${providerName}.` };
  }
  const cents = priceToCents(normalized);
  if (cents === null) {
    return { normalized: null, error: `Ingresa un precio válido para ${providerName}.` };
  }
  const step = Math.max(1, priceStepCents || 1);
  if (cents % step !== 0) {
    const formattedStep = (step / 100).toFixed(2);
    return {
      normalized: null,
      error: `El precio para ${providerName} debe ser múltiplo de ${currencySymbol} ${formattedStep}.`,
    };
  }
  return { normalized: formatCanonicalPrice(normalized) };
}

export function isPriceBelowLocal(deliveryRaw: string, localRaw: string): boolean {
  const deliveryCents = priceToCents(deliveryRaw);
  const localCents = priceToCents(localRaw);
  return deliveryCents !== null && localCents !== null && deliveryCents < localCents;
}

export function canUpdateConnectionPrice(connection: {
  active?: boolean;
  verification?: { level?: string; contract?: { operations?: string[] } };
}): boolean {
  return connection.active !== false
    && connection.verification?.level === "declared"
    && Boolean(connection.verification.contract?.operations?.includes("catalog.price"));
}
