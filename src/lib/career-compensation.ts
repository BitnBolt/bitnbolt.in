export const COMPENSATION_TYPES = ['unpaid', 'stipend', 'paid_certificate'] as const;
export type CompensationType = (typeof COMPENSATION_TYPES)[number];

export type CompensationTerms = {
  compensationType: CompensationType;
  stipend?: string;
  certificateFee?: number;
};

/** Jobs saved before compensation types existed only have a free-text stipend. */
export function resolveJobTerms(job: {
  compensationType?: CompensationType;
  stipend?: string;
  certificateFee?: number;
}): CompensationTerms {
  const compensationType = job.compensationType || (job.stipend ? 'stipend' : 'unpaid');
  return {
    compensationType,
    stipend: compensationType === 'stipend' ? job.stipend : undefined,
    certificateFee: compensationType === 'paid_certificate' ? job.certificateFee : undefined,
  };
}

/** Validate terms sent by the admin app. */
export function parseTerms(body: {
  compensationType?: unknown;
  stipend?: unknown;
  certificateFee?: unknown;
}): { terms: CompensationTerms; error?: undefined } | { terms?: undefined; error: string } {
  const type = body.compensationType as CompensationType;
  if (!COMPENSATION_TYPES.includes(type)) return { error: 'Invalid compensation type' };

  if (type === 'stipend') {
    const stipend = String(body.stipend ?? '').trim();
    if (!stipend) return { error: 'Stipend details are required when BitnBolt pays' };
    return { terms: { compensationType: type, stipend } };
  }

  if (type === 'paid_certificate') {
    const fee = Math.round(Number(body.certificateFee) * 100) / 100;
    if (!Number.isFinite(fee) || fee < 1) {
      return { error: 'Certificate fee must be at least ₹1' };
    }
    return { terms: { compensationType: type, certificateFee: fee } };
  }

  return { terms: { compensationType: type } };
}
