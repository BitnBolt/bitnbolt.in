/** Product `shippingInfo.weight` is stored in grams. Shiprocket expects kg. */
export function gramsToKg(grams: number | undefined | null, quantity = 1): number {
  const g = Number(grams);
  const perUnitGrams = Number.isFinite(g) && g > 0 ? g : 500; // default 500g
  const qty = Math.max(1, Number(quantity) || 1);
  return Math.max(0.1, (perUnitGrams / 1000) * qty);
}
