import { refundAmount } from '../refund-amount';

describe('refundAmount', () => {
  it('returns the amount that was paid', () => {
    expect(refundAmount(180)).toBe(180);
  });

  it('returns zero when the order was fully discounted', () => {
    expect(refundAmount(0)).toBe(0);
  });

  it('rejects a negative or non-finite amount', () => {
    expect(() => refundAmount(-1)).toThrow('Refund amount must be a non-negative finite number');
    expect(() => refundAmount(Number.NaN)).toThrow(
      'Refund amount must be a non-negative finite number',
    );
  });
});
