export function refundAmount(amountPaid: number): number {
  if (!Number.isFinite(amountPaid) || amountPaid < 0) {
    throw new Error('Refund amount must be a non-negative finite number');
  }

  return amountPaid;
}
