import { PromotionDiscountType } from '@prisma/client';

const CENTS = 100;
const PERCENT_BASIS = 100 * CENTS;

export type DiscountBreakdown = {
  subtotal: number;
  discount: number;
  total: number;
};

export function calculateDiscount(
  subtotal: number,
  discountType: PromotionDiscountType,
  discountValue: number,
): DiscountBreakdown {
  const subtotalCents = toCents(subtotal);
  const valueCents = toCents(discountValue);

  if (subtotalCents < 0 || valueCents <= 0) {
    throw new Error('Discount inputs must be a non-negative subtotal and a positive discount');
  }

  let discountCents: number;

  if (discountType === PromotionDiscountType.PERCENT) {
    if (valueCents > PERCENT_BASIS) {
      throw new Error('Percentage discount cannot exceed 100');
    }

    discountCents = Math.round((subtotalCents * valueCents) / PERCENT_BASIS);
  } else {
    discountCents = valueCents;
  }

  if (discountCents > subtotalCents) {
    discountCents = subtotalCents;
  }

  return {
    subtotal: fromCents(subtotalCents),
    discount: fromCents(discountCents),
    total: fromCents(subtotalCents - discountCents),
  };
}

function toCents(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error('Amount must be a finite number');
  }

  return Math.round(amount * CENTS);
}

function fromCents(cents: number): number {
  return cents / CENTS;
}
