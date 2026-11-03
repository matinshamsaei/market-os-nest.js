import { Test, TestingModule } from '@nestjs/testing';
import { CouponStatus, PromotionDiscountType, PromotionStatus, UserRole } from '@prisma/client';

import type { TokenPayload } from '@/shared/types';

import { PromotionsController } from '../promotions.controller';
import { PromotionsService } from '../promotions.service';

describe('PromotionsController', () => {
  let controller: PromotionsController;

  const promotionsService = {
    getPromotions: jest.fn(),
    previewCoupon: jest.fn(),
    getPromotion: jest.fn(),
    createPromotion: jest.fn(),
    updatePromotion: jest.fn(),
    createCoupon: jest.fn(),
    updateCoupon: jest.fn(),
    assignCoupon: jest.fn(),
    removeCouponAssignment: jest.fn(),
  };

  const admin: TokenPayload = {
    userId: 'admin-1',
    email: 'admin@test.com',
    role: UserRole.ADMIN,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PromotionsController],
      providers: [{ provide: PromotionsService, useValue: promotionsService }],
    }).compile();

    controller = module.get(PromotionsController);
    jest.clearAllMocks();
  });

  it('lists promotions for the current user', async () => {
    const query = { page: 1, perPage: 10 };
    const response = { data: [], meta: { page: 1, perPage: 10, total: 0, totalPages: 0 } };
    promotionsService.getPromotions.mockResolvedValue(response);

    await expect(controller.getPromotions(admin, query)).resolves.toEqual(response);
    expect(promotionsService.getPromotions).toHaveBeenCalledWith(admin, query);
  });

  it('creates a promotion', async () => {
    const body = {
      name: 'Spring Sale',
      discount: 10,
      discountType: PromotionDiscountType.PERCENT,
      expiresAt: new Date('2026-02-01T00:00:00.000Z'),
    };
    const response = { id: 'promo-1', ...body, status: PromotionStatus.DRAFT };
    promotionsService.createPromotion.mockResolvedValue(response);

    await expect(controller.createPromotion(body)).resolves.toEqual(response);
    expect(promotionsService.createPromotion).toHaveBeenCalledWith(body);
  });

  it('normalizes a coupon code before updating it', async () => {
    promotionsService.updateCoupon.mockResolvedValue({ code: 'SPRING10' });

    await controller.updateCoupon('promo-1', ' spring10 ', { status: CouponStatus.ACTIVE });

    expect(promotionsService.updateCoupon).toHaveBeenCalledWith('promo-1', 'SPRING10', {
      status: CouponStatus.ACTIVE,
    });
  });
});
