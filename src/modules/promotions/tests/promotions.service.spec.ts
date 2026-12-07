import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  CouponScope,
  CouponStatus,
  Prisma,
  PromotionDiscountType,
  PromotionStatus,
  UserRole,
} from '@prisma/client';

import type { TokenPayload } from '@/shared/types';

import { PromotionsRepository } from '../promotions.repository';
import { PromotionsService } from '../promotions.service';

describe('PromotionsService', () => {
  let service: PromotionsService;

  const repository = {
    findPromotions: jest.fn(),
    findPromotionById: jest.fn(),
    createPromotion: jest.fn(),
    updatePromotion: jest.fn(),
    findCouponByCode: jest.fn(),
    countUserRedemptions: jest.fn(),
    lockCoupon: jest.fn(),
    reserveUsage: jest.fn(),
    createRedemption: jest.fn(),
    findCoupon: jest.fn(),
    createCoupon: jest.fn(),
    updateCoupon: jest.fn(),
    findUserById: jest.fn(),
    createAssignment: jest.fn(),
    deleteAssignment: jest.fn(),
  };

  const admin: TokenPayload = {
    userId: 'admin-1',
    email: 'admin@test.com',
    role: UserRole.ADMIN,
  };
  const customer: TokenPayload = {
    userId: 'customer-1',
    email: 'customer@test.com',
    role: UserRole.CUSTOMER,
  };

  const startsAt = new Date('2026-01-01T00:00:00.000Z');
  const expiresAt = new Date('2026-02-01T00:00:00.000Z');

  const promotion = {
    id: 'promo-1',
    name: 'Spring Sale',
    description: null,
    discount: new Prisma.Decimal(10),
    discountType: PromotionDiscountType.PERCENT,
    status: PromotionStatus.ACTIVE,
    startsAt,
    expiresAt,
    createdAt: startsAt,
    updatedAt: startsAt,
    coupons: [],
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PromotionsService, { provide: PromotionsRepository, useValue: repository }],
    }).compile();

    service = module.get(PromotionsService);
    jest.clearAllMocks();
    repository.countUserRedemptions.mockResolvedValue(0);
    jest.useFakeTimers().setSystemTime(new Date('2026-01-15T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rejects a percentage discount above 100', async () => {
    await expect(
      service.createPromotion({
        name: 'Too much',
        discount: 101,
        discountType: PromotionDiscountType.PERCENT,
        expiresAt,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(repository.createPromotion).not.toHaveBeenCalled();
  });

  it('rejects a promotion that ends before it starts', async () => {
    await expect(
      service.createPromotion({
        name: 'Backwards',
        discount: 5,
        discountType: PromotionDiscountType.FIXED,
        startsAt: expiresAt,
        expiresAt: startsAt,
      }),
    ).rejects.toThrow('Promotion end must be after its start');
  });

  it('stores a valid promotion with a decimal discount', async () => {
    repository.createPromotion.mockResolvedValue(promotion);

    const response = await service.createPromotion({
      name: 'Spring Sale',
      discount: 10,
      discountType: PromotionDiscountType.PERCENT,
      startsAt,
      expiresAt,
    });

    expect(repository.createPromotion).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Spring Sale',
        discountType: PromotionDiscountType.PERCENT,
        status: PromotionStatus.DRAFT,
      }),
    );
    const saved = repository.createPromotion.mock.calls[0][0] as { discount: Prisma.Decimal };
    expect(saved.discount.toNumber()).toBe(10);
    expect(response.discount).toBe(10);
  });

  it('hides a draft promotion from a customer', async () => {
    repository.findPromotionById.mockResolvedValue({
      ...promotion,
      status: PromotionStatus.DRAFT,
    });

    await expect(service.getPromotion(promotion.id, customer)).rejects.toThrow(NotFoundException);
  });

  it('shows a customer only active coupons they are allowed to use', async () => {
    repository.findPromotionById.mockResolvedValue({
      ...promotion,
      coupons: [
        coupon('GLOBAL10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
        coupon('SECRET', CouponScope.USER_SPECIFIC, CouponStatus.ACTIVE, ['customer-1']),
        coupon('OTHER', CouponScope.USER_SPECIFIC, CouponStatus.ACTIVE, ['customer-2']),
        coupon('OFF', CouponScope.GLOBAL, CouponStatus.INACTIVE),
      ],
    });

    const response = await service.getPromotion(promotion.id, customer);

    expect(response.coupons.map((item) => item.code)).toEqual(['GLOBAL10', 'SECRET']);
    expect(response.coupons[0]?.assignedUserIds).toBeUndefined();
  });

  it('rejects a usage limit below the current usage count', async () => {
    repository.findPromotionById.mockResolvedValue(promotion);
    repository.findCoupon.mockResolvedValue(
      coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
    );

    await expect(service.updateCoupon(promotion.id, 'SPRING10', { usageLimit: 1 })).rejects.toThrow(
      'Usage limit cannot be lower than the current usage count',
    );
  });

  it('rejects assigning a global coupon', async () => {
    repository.findPromotionById.mockResolvedValue(promotion);
    repository.findCoupon.mockResolvedValue(
      coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
    );

    await expect(
      service.assignCoupon(promotion.id, 'SPRING10', { userId: customer.userId }),
    ).rejects.toThrow('Only user-specific coupons can be assigned');
  });

  it('rejects a duplicate coupon code', async () => {
    repository.findPromotionById.mockResolvedValue(promotion);
    repository.createCoupon.mockResolvedValue(null);

    await expect(service.createCoupon(promotion.id, { code: 'SPRING10' })).rejects.toThrow(
      'Coupon code already exists',
    );
  });

  it('lists only active promotions for a customer', async () => {
    repository.findPromotions.mockResolvedValue({
      data: [promotion],
      meta: { page: 1, perPage: 10, total: 1, totalPages: 1 },
    });

    await service.getPromotions(customer, { page: 1, perPage: 10, status: PromotionStatus.DRAFT });

    expect(repository.findPromotions).toHaveBeenCalledWith(
      {
        status: PromotionStatus.ACTIVE,
        startsAt: { lte: new Date('2026-01-15T00:00:00.000Z') },
        expiresAt: { gt: new Date('2026-01-15T00:00:00.000Z') },
      },
      1,
      10,
    );
  });

  it('previews a percentage discount for an active global coupon', async () => {
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      promotion,
    });

    await expect(
      service.previewCoupon(customer, { code: 'SPRING10', subtotal: 199.99 }),
    ).resolves.toEqual({
      code: 'SPRING10',
      promotionId: promotion.id,
      promotionName: promotion.name,
      discountType: PromotionDiscountType.PERCENT,
      discountValue: 10,
      subtotal: 199.99,
      discount: 20,
      total: 179.99,
    });
  });

  it('hides a user-specific coupon that is not assigned to the caller', async () => {
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('VIP10', CouponScope.USER_SPECIFIC, CouponStatus.ACTIVE, ['someone-else']),
      promotion,
    });

    await expect(service.previewCoupon(customer, { code: 'VIP10', subtotal: 50 })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('does not record a redemption when the usage reservation loses', async () => {
    const db = {} as Prisma.TransactionClient;
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      perUserUsageLimit: null,
      promotion,
    });
    repository.reserveUsage.mockResolvedValue(false);

    await expect(
      service.recordRedemption(db, {
        userId: customer.userId,
        orderId: 'order-1',
        quote: {
          code: 'spring10',
          promotionId: promotion.id,
          promotionName: promotion.name,
          discountType: PromotionDiscountType.PERCENT,
          discountValue: 10,
          subtotal: 50,
          discount: 5,
          total: 45,
        },
      }),
    ).rejects.toThrow('Coupon usage limit has been reached');
    expect(repository.lockCoupon).toHaveBeenCalledWith(db, 'SPRING10');
    expect(repository.createRedemption).not.toHaveBeenCalled();
  });

  it('does not reserve usage when the customer is already at the per-user limit', async () => {
    const db = {} as Prisma.TransactionClient;
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      promotion,
    });
    repository.countUserRedemptions.mockResolvedValue(1);

    await expect(
      service.recordRedemption(db, {
        userId: customer.userId,
        orderId: 'order-1',
        quote: {
          code: 'SPRING10',
          promotionId: promotion.id,
          promotionName: promotion.name,
          discountType: PromotionDiscountType.PERCENT,
          discountValue: 10,
          subtotal: 50,
          discount: 5,
          total: 45,
        },
      }),
    ).rejects.toThrow('You have already used this coupon the maximum number of times');
    expect(repository.lockCoupon).toHaveBeenCalledWith(db, 'SPRING10');
    expect(repository.reserveUsage).not.toHaveBeenCalled();
    expect(repository.createRedemption).not.toHaveBeenCalled();
  });

  it('stores the quoted discount and does not re-read the promotion', async () => {
    const db = {} as Prisma.TransactionClient;
    repository.reserveUsage.mockResolvedValue(true);
    repository.createRedemption.mockResolvedValue({ id: 'redemption-1' });
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      promotion: { ...promotion, discount: new Prisma.Decimal(50) },
    });

    await service.recordRedemption(db, {
      userId: customer.userId,
      orderId: 'order-1',
      quote: {
        code: 'SPRING10',
        promotionId: promotion.id,
        promotionName: 'Spring Sale',
        discountType: PromotionDiscountType.PERCENT,
        discountValue: 10,
        subtotal: 200,
        discount: 20,
        total: 180,
      },
    });

    expect(repository.createRedemption).toHaveBeenCalledWith(db, {
      couponCode: 'SPRING10',
      userId: customer.userId,
      orderId: 'order-1',
      promotionId: promotion.id,
      promotionNameSnapshot: 'Spring Sale',
      discountType: PromotionDiscountType.PERCENT,
      discountValue: 10,
      discountAmount: 20,
      chargedAmount: 180,
    });
  });

  it('rejects a coupon the customer has already used up', async () => {
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      promotion,
    });
    repository.countUserRedemptions.mockResolvedValue(1);

    await expect(
      service.previewCoupon(customer, { code: 'SPRING10', subtotal: 50 }),
    ).rejects.toThrow('You have already used this coupon the maximum number of times');
  });

  it('rejects a coupon whose usage limit is exhausted', async () => {
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      usageLimit: 4,
      promotion,
    });

    await expect(
      service.previewCoupon(customer, { code: 'SPRING10', subtotal: 50 }),
    ).rejects.toThrow('Coupon usage limit has been reached');
  });

  it('rejects a coupon outside the promotion window', async () => {
    repository.findCouponByCode.mockResolvedValue({
      ...coupon('SPRING10', CouponScope.GLOBAL, CouponStatus.ACTIVE),
      promotion: { ...promotion, expiresAt: new Date('2026-01-10T00:00:00.000Z') },
    });

    await expect(
      service.previewCoupon(customer, { code: 'SPRING10', subtotal: 50 }),
    ).rejects.toThrow('Promotion is not active');
  });

  it('lets an admin filter by status', async () => {
    repository.findPromotions.mockResolvedValue({
      data: [],
      meta: { page: 1, perPage: 10, total: 0, totalPages: 0 },
    });

    await service.getPromotions(admin, { page: 1, perPage: 10, status: PromotionStatus.DRAFT });

    expect(repository.findPromotions).toHaveBeenCalledWith(
      { status: PromotionStatus.DRAFT },
      1,
      10,
    );
  });

  function coupon(
    code: string,
    scope: CouponScope,
    status: CouponStatus,
    assignedUserIds: string[] = [],
  ) {
    return {
      code,
      promotionId: promotion.id,
      scope,
      status,
      usageLimit: 100,
      perUserUsageLimit: 1,
      usageCount: 4,
      createdAt: startsAt,
      updatedAt: startsAt,
      assignments: assignedUserIds.map((userId) => ({ userId })),
    };
  }
});
