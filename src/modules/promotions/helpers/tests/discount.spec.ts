import { PromotionDiscountType } from '@prisma/client';

import { calculateDiscount } from '../discount';

describe('calculateDiscount', () => {
  it('applies a percentage and rounds half up to cents', () => {
    expect(calculateDiscount(10.05, PromotionDiscountType.PERCENT, 10)).toEqual({
      subtotal: 10.05,
      discount: 1.01,
      total: 9.04,
    });
  });

  it('applies a percentage to a price that is not a whole cent multiple of ten', () => {
    expect(calculateDiscount(199.99, PromotionDiscountType.PERCENT, 10)).toEqual({
      subtotal: 199.99,
      discount: 20,
      total: 179.99,
    });
  });

  it('caps a percentage discount at the subtotal', () => {
    expect(calculateDiscount(19.99, PromotionDiscountType.PERCENT, 100)).toEqual({
      subtotal: 19.99,
      discount: 19.99,
      total: 0,
    });
  });

  it('applies a fixed discount', () => {
    expect(calculateDiscount(40, PromotionDiscountType.FIXED, 15.5)).toEqual({
      subtotal: 40,
      discount: 15.5,
      total: 24.5,
    });
  });

  it('does not let a fixed discount exceed the subtotal', () => {
    expect(calculateDiscount(40, PromotionDiscountType.FIXED, 50)).toEqual({
      subtotal: 40,
      discount: 40,
      total: 0,
    });
  });

  it('returns a zero discount for a zero subtotal', () => {
    expect(calculateDiscount(0, PromotionDiscountType.FIXED, 15)).toEqual({
      subtotal: 0,
      discount: 0,
      total: 0,
    });
  });
});
