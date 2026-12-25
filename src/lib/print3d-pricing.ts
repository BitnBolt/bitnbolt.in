export const PRINT_MATERIALS: Record<string, { label: string; filamentInrPerKg: number; sellInrPerG: number }> = {
  pla: { label: 'PLA', filamentInrPerKg: 900, sellInrPerG: 4.5 },
  silk: { label: 'Silk PLA', filamentInrPerKg: 1200, sellInrPerG: 5.5 },
  petg: { label: 'PETG', filamentInrPerKg: 1100, sellInrPerG: 5.5 },
  abs: { label: 'ABS', filamentInrPerKg: 1000, sellInrPerG: 5 },
  asa: { label: 'ASA', filamentInrPerKg: 1300, sellInrPerG: 6 },
  tpu: { label: 'TPU 95A', filamentInrPerKg: 1600, sellInrPerG: 8 },
  unknown: { label: 'Not sure yet', filamentInrPerKg: 900, sellInrPerG: 5 },
};

export const DOWNLOAD_INR_PER_G = 1.5;
export const MIN_DOWNLOAD_INR = 49;
export const SETUP_FEE_INR = 99;
export const MIN_JOB_INR = 199;
export const GST_RATE = 0.18;
export const RUSH_MARKUP = 0.25;

export function normalizeMaterial(id?: string | null) {
  const key = String(id || 'unknown').toLowerCase();
  if (key in PRINT_MATERIALS) return key;
  if (key.includes('petg')) return 'petg';
  if (key.includes('silk')) return 'silk';
  if (key.includes('tpu')) return 'tpu';
  if (key.includes('asa')) return 'asa';
  if (key.includes('abs')) return 'abs';
  if (key.includes('pla')) return 'pla';
  return 'unknown';
}

export function quoteDownload(weightG: number, material?: string | null) {
  const grams = Math.max(0, Number(weightG) || 0);
  const materialId = normalizeMaterial(material);
  const subtotalInr = Math.max(MIN_DOWNLOAD_INR, Math.ceil(grams * DOWNLOAD_INR_PER_G));
  const gstInr = Math.round(subtotalInr * GST_RATE);
  return {
    kind: 'download' as const,
    material: materialId,
    materialLabel: PRINT_MATERIALS[materialId].label,
    weightG: Math.round(grams * 10) / 10,
    subtotalInr,
    gstInr,
    totalInr: subtotalInr + gstInr,
  };
}

export function quotePrint(opts: { weightG: number; material?: string | null; quantity?: number; rush?: boolean }) {
  const weightGEach = Math.max(0, Number(opts.weightG) || 0);
  if (!(weightGEach > 0)) return null;
  const quantity = Math.max(1, Math.round(Number(opts.quantity) || 1));
  const material = normalizeMaterial(opts.material);
  const rate = PRINT_MATERIALS[material];
  const weightGTotal = weightGEach * quantity;
  const printInr = weightGTotal * rate.sellInrPerG;
  let subtotalInr = Math.max(MIN_JOB_INR, SETUP_FEE_INR + printInr);
  const rushInr = opts.rush ? Math.round(subtotalInr * RUSH_MARKUP) : 0;
  subtotalInr += rushInr;
  const gstInr = Math.round(subtotalInr * GST_RATE);
  return {
    kind: 'print' as const,
    material,
    materialLabel: rate.label,
    quantity,
    weightGEach,
    weightGTotal,
    filamentCostInr: Math.round((weightGTotal / 1000) * rate.filamentInrPerKg),
    setupInr: SETUP_FEE_INR,
    printInr: Math.round(printInr),
    rushInr,
    subtotalInr: Math.round(subtotalInr),
    gstInr,
    totalInr: Math.round(subtotalInr + gstInr),
  };
}
