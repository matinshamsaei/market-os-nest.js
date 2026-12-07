import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import {
  CouponScope,
  CouponStatus,
  Prisma,
  PromotionDiscountType,
  PromotionStatus,
  UserRole,
} from '@prisma/client';

import type { Coupon, Promotion } from '@prisma/client';

import type { PaginatedResult } from '@/shared/pagination';
import type { TokenPayload } from '@/shared/types';
import { isObjectEmpty } from '@/shared/utils';

import {
  AssignCouponDto,
  CouponPreviewResponseDto,
  CouponResponseDto,
  CreateCouponDto,
  CreatePromotionDto,
  GetPromotionsQueryDto,
  PreviewCouponDto,
  PromotionResponseDto,
  UpdateCouponDto,
  UpdatePromotionDto,
  UserCouponResponseDto,
} from './dto';
import { calculateDiscount } from './helpers/discount';
import { activePromotionWhere, PromotionsRepository } from './promotions.repository';
import type {
  CouponWithAssignments,
  CouponWithPromotion,
  PromotionWithCoupons,
} from './promotions.repository';

const PERCENT_MAX = 100;

@Injectable()
export class PromotionsService {
  constructor(private readonly promotionsRepository: PromotionsRepository) {}

  async getPromotions(
    user: TokenPayload,
    query: GetPromotionsQueryDto,
  ): Promise<PaginatedResult<PromotionResponseDto>> {
    const where =
      user.role === UserRole.ADMIN
        ? { ...(query.status ? { status: query.status } : {}) }
        : activePromotionWhere(new Date());
    const page = await this.promotionsRepository.findPromotions(where, query.page, query.perPage);

    return {
      ...page,
      data: page.data.map((promotion) => this.presentPromotion(promotion)),
    };
  }

  async getPromotion(
    id: string,
    user: TokenPayload,
  ): Promise<PromotionResponseDto & { coupons: CouponResponseDto[] }> {
    const promotion = await this.requirePromotion(id);
    this.assertCustomerCanView(promotion, user);

    return {
      ...this.presentPromotion(promotion),
      coupons: this.visibleCoupons(promotion, user).map((coupon) =>
        this.presentCoupon(coupon, user.role === UserRole.ADMIN),
      ),
    };
  }

  async createPromotion(body: CreatePromotionDto): Promise<PromotionResponseDto> {
    const startsAt = body.startsAt ?? new Date();
    this.assertPromotionRules({
      discount: body.discount,
      discountType: body.discountType,
      startsAt,
      expiresAt: body.expiresAt,
      status: body.status ?? PromotionStatus.DRAFT,
    });

    const promotion = await this.promotionsRepository.createPromotion({
      name: body.name,
      description: body.description ?? null,
      discount: new Prisma.Decimal(body.discount),
      discountType: body.discountType,
      status: body.status ?? PromotionStatus.DRAFT,
      startsAt,
      expiresAt: body.expiresAt,
    });

    return this.presentPromotion(promotion);
  }

  async updatePromotion(id: string, body: UpdatePromotionDto): Promise<PromotionResponseDto> {
    if (!body || isObjectEmpty(body)) {
      throw new BadRequestException('Body cannot be empty');
    }

    const current = await this.requirePromotion(id);
    const next = {
      discount: body.discount ?? this.toNumber(current.discount),
      discountType: body.discountType ?? current.discountType,
      startsAt: body.startsAt ?? current.startsAt,
      expiresAt: body.expiresAt ?? current.expiresAt,
      status: body.status ?? current.status,
    };
    this.assertPromotionRules(next);
    this.assertStatusTransition(current.status, next.status);

    const promotion = await this.promotionsRepository.updatePromotion(id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.discount !== undefined ? { discount: new Prisma.Decimal(body.discount) } : {}),
      ...(body.discountType !== undefined ? { discountType: body.discountType } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.startsAt !== undefined ? { startsAt: body.startsAt } : {}),
      ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt } : {}),
    });

    return this.presentPromotion(promotion);
  }

  async createCoupon(promotionId: string, body: CreateCouponDto): Promise<CouponResponseDto> {
    await this.requirePromotion(promotionId);
    this.assertCouponLimits(
      this.readLimit(body.usageLimit),
      this.readLimit(body.perUserUsageLimit),
    );

    const coupon = await this.promotionsRepository.createCoupon({
      code: body.code,
      scope: body.scope ?? CouponScope.GLOBAL,
      status: body.status ?? CouponStatus.INACTIVE,
      usageLimit: body.usageLimit ?? null,
      perUserUsageLimit: body.perUserUsageLimit ?? null,
      promotion: { connect: { id: promotionId } },
    });

    if (!coupon) {
      throw new BadRequestException('Coupon code already exists');
    }

    return this.presentCoupon(coupon, true);
  }

  async updateCoupon(
    promotionId: string,
    code: string,
    body: UpdateCouponDto,
  ): Promise<CouponResponseDto> {
    if (!body || isObjectEmpty(body)) {
      throw new BadRequestException('Body cannot be empty');
    }

    const coupon = await this.requireCoupon(promotionId, code);
    if (body.code && body.code !== coupon.code) {
      throw new BadRequestException('Coupon code cannot be changed');
    }

    const usageLimit = this.readLimit(
      body.usageLimit === undefined ? coupon.usageLimit : body.usageLimit,
    );
    const perUserUsageLimit = this.readLimit(
      body.perUserUsageLimit === undefined ? coupon.perUserUsageLimit : body.perUserUsageLimit,
    );
    this.assertCouponLimits(usageLimit, perUserUsageLimit);

    const usageCount = this.readCount(coupon.usageCount);
    if (usageLimit !== null && usageLimit < usageCount) {
      throw new BadRequestException('Usage limit cannot be lower than the current usage count');
    }

    const scope = body.scope ?? coupon.scope;
    const updated = await this.promotionsRepository.updateCoupon(
      coupon.code,
      {
        ...(body.scope !== undefined ? { scope: body.scope } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.usageLimit !== undefined ? { usageLimit: body.usageLimit } : {}),
        ...(body.perUserUsageLimit !== undefined
          ? { perUserUsageLimit: body.perUserUsageLimit }
          : {}),
      },
      coupon.scope === CouponScope.USER_SPECIFIC && scope === CouponScope.GLOBAL,
    );

    return this.presentCoupon(updated, true);
  }

  async previewCoupon(
    user: TokenPayload,
    body: PreviewCouponDto,
  ): Promise<CouponPreviewResponseDto> {
    const quote = await this.quoteCoupon(user.userId, body.code, body.subtotal);

    return quote;
  }

  async quoteCoupon(
    userId: string,
    couponCode: string,
    subtotal: number,
    db?: Prisma.TransactionClient,
  ): Promise<CouponPreviewResponseDto> {
    const code = couponCode.trim().toUpperCase();
    const coupon = await this.promotionsRepository.findCouponByCode(code, db);

    if (!coupon) {
      throw new NotFoundException('Coupon not found');
    }

    const redeemedByUser = await this.promotionsRepository.countUserRedemptions(
      coupon.code,
      userId,
      db,
    );
    this.assertCouponCanBeApplied(coupon, userId, new Date(), redeemedByUser);

    const breakdown = calculateDiscount(
      subtotal,
      coupon.promotion.discountType,
      this.toNumber(coupon.promotion.discount),
    );

    return {
      code: coupon.code,
      promotionId: coupon.promotionId,
      promotionName: coupon.promotion.name,
      discountType: coupon.promotion.discountType,
      discountValue: this.toNumber(coupon.promotion.discount),
      ...breakdown,
    };
  }

  async recordRedemption(
    db: Prisma.TransactionClient,
    input: { userId: string; orderId: string; quote: CouponPreviewResponseDto },
  ): Promise<void> {
    const code = input.quote.code.trim().toUpperCase();
    await this.promotionsRepository.lockCoupon(db, code);
    await this.assertPerUserLimitAvailable(db, code, input.userId);
    const reserved = await this.promotionsRepository.reserveUsage(db, code);

    if (!reserved) {
      throw new BadRequestException('Coupon usage limit has been reached');
    }

    await this.promotionsRepository.createRedemption(db, {
      couponCode: code,
      userId: input.userId,
      orderId: input.orderId,
      promotionId: input.quote.promotionId,
      promotionNameSnapshot: input.quote.promotionName,
      discountType: input.quote.discountType,
      discountValue: input.quote.discountValue,
      discountAmount: input.quote.discount,
      chargedAmount: input.quote.total,
    });
  }

  async releaseRedemption(db: Prisma.TransactionClient, orderId: string): Promise<void> {
    const redemption = await this.promotionsRepository.findRedemptionByOrderId(orderId, db);

    if (!redemption) {
      return;
    }

    await this.promotionsRepository.lockCoupon(db, redemption.couponCode);
    await this.promotionsRepository.deleteRedemption(db, redemption.id);
    await this.promotionsRepository.releaseUsage(db, redemption.couponCode);
  }

  async assignCoupon(
    promotionId: string,
    code: string,
    body: AssignCouponDto,
  ): Promise<UserCouponResponseDto> {
    const coupon = await this.requireCoupon(promotionId, code);

    if (coupon.scope !== CouponScope.USER_SPECIFIC) {
      throw new BadRequestException('Only user-specific coupons can be assigned');
    }

    const user = await this.promotionsRepository.findUserById(body.userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const assignment = await this.promotionsRepository.createAssignment(body.userId, coupon.code);

    if (!assignment) {
      throw new NotFoundException('Coupon assignment not found');
    }

    return assignment;
  }

  async removeCouponAssignment(promotionId: string, code: string, userId: string): Promise<void> {
    const coupon = await this.requireCoupon(promotionId, code);
    const removed = await this.promotionsRepository.deleteAssignment(userId, coupon.code);

    if (!removed) {
      throw new NotFoundException('Coupon assignment not found');
    }
  }

  private async requirePromotion(id: string): Promise<PromotionWithCoupons> {
    const promotion = await this.promotionsRepository.findPromotionById(id);

    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return promotion;
  }

  private async requireCoupon(promotionId: string, code: string): Promise<CouponWithAssignments> {
    await this.requirePromotion(promotionId);
    const coupon = await this.promotionsRepository.findCoupon(promotionId, code);

    if (!coupon) {
      throw new NotFoundException('Coupon not found');
    }

    return coupon;
  }

  private async assertPerUserLimitAvailable(
    db: Prisma.TransactionClient,
    couponCode: string,
    userId: string,
  ): Promise<void> {
    const coupon = await this.promotionsRepository.findCouponByCode(couponCode, db);

    if (!coupon) {
      throw new NotFoundException('Coupon not found');
    }

    const perUserUsageLimit = this.readLimit(coupon.perUserUsageLimit);

    if (perUserUsageLimit === null) {
      return;
    }

    const redeemedByUser = await this.promotionsRepository.countUserRedemptions(
      couponCode,
      userId,
      db,
    );

    if (redeemedByUser >= perUserUsageLimit) {
      throw new BadRequestException(
        'You have already used this coupon the maximum number of times',
      );
    }
  }

  private assertCouponCanBeApplied(
    coupon: CouponWithPromotion,
    userId: string,
    now: Date,
    redeemedByUser: number,
  ): void {
    if (coupon.status !== CouponStatus.ACTIVE) {
      throw new BadRequestException('Coupon is not active');
    }

    const promotion = coupon.promotion;
    const promotionIsLive =
      promotion.status === PromotionStatus.ACTIVE &&
      promotion.startsAt <= now &&
      promotion.expiresAt > now;

    if (!promotionIsLive) {
      throw new BadRequestException('Promotion is not active');
    }

    if (
      coupon.scope === CouponScope.USER_SPECIFIC &&
      !coupon.assignments.some((assignment) => assignment.userId === userId)
    ) {
      throw new NotFoundException('Coupon not found');
    }

    const usageLimit = this.readLimit(coupon.usageLimit);
    const usageCount = this.readCount(coupon.usageCount);

    if (usageLimit !== null && usageCount >= usageLimit) {
      throw new BadRequestException('Coupon usage limit has been reached');
    }

    const perUserUsageLimit = this.readLimit(coupon.perUserUsageLimit);

    if (perUserUsageLimit !== null && redeemedByUser >= perUserUsageLimit) {
      throw new BadRequestException(
        'You have already used this coupon the maximum number of times',
      );
    }
  }

  private assertCustomerCanView(promotion: Promotion, user: TokenPayload): void {
    if (user.role === UserRole.ADMIN) {
      return;
    }

    const now = new Date();
    const visible =
      promotion.status === PromotionStatus.ACTIVE &&
      promotion.startsAt <= now &&
      promotion.expiresAt > now;

    if (!visible) {
      throw new NotFoundException('Promotion not found');
    }
  }

  private visibleCoupons(
    promotion: PromotionWithCoupons,
    user: TokenPayload,
  ): CouponWithAssignments[] {
    if (user.role === UserRole.ADMIN) {
      return promotion.coupons;
    }

    return promotion.coupons.filter((coupon) => {
      if (coupon.status !== CouponStatus.ACTIVE) {
        return false;
      }

      if (coupon.scope === CouponScope.GLOBAL) {
        return true;
      }

      return coupon.assignments.some((assignment) => assignment.userId === user.userId);
    });
  }

  private assertPromotionRules(input: {
    discount: number;
    discountType: PromotionDiscountType;
    startsAt: Date;
    expiresAt: Date;
    status: PromotionStatus;
  }): void {
    if (input.discount <= 0) {
      throw new BadRequestException('Discount must be greater than zero');
    }

    if (input.discountType === PromotionDiscountType.PERCENT && input.discount > PERCENT_MAX) {
      throw new BadRequestException('Percentage discount cannot exceed 100');
    }

    if (input.expiresAt <= input.startsAt) {
      throw new BadRequestException('Promotion end must be after its start');
    }

    if (!Object.values(PromotionStatus).includes(input.status)) {
      throw new BadRequestException('Promotion status is invalid');
    }
  }

  private assertStatusTransition(current: PromotionStatus, next: PromotionStatus): void {
    if (current === next) {
      return;
    }

    if (next === PromotionStatus.DRAFT) {
      throw new BadRequestException('Promotion cannot return to draft');
    }
  }

  private assertCouponLimits(usageLimit: number | null, perUserUsageLimit: number | null): void {
    if (usageLimit !== null && perUserUsageLimit !== null && perUserUsageLimit > usageLimit) {
      throw new BadRequestException('Per-user usage limit cannot exceed the total usage limit');
    }
  }

  private readLimit(value: unknown): number | null {
    if (value === undefined || value === null) {
      return null;
    }

    if (typeof value === 'number' && Number.isInteger(value) && value >= 1) {
      return value;
    }

    throw new BadRequestException('Usage limit must be a whole number of at least 1');
  }

  private readCount(value: unknown): number {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      return value;
    }

    throw new BadRequestException('Coupon usage count is invalid');
  }

  private presentPromotion(promotion: Promotion): PromotionResponseDto {
    return {
      id: promotion.id,
      name: promotion.name,
      description: promotion.description,
      discount: this.toNumber(promotion.discount),
      discountType: promotion.discountType,
      status: promotion.status,
      startsAt: promotion.startsAt,
      expiresAt: promotion.expiresAt,
      createdAt: promotion.createdAt,
      updatedAt: promotion.updatedAt,
    };
  }

  private presentCoupon(
    coupon: Coupon | CouponWithAssignments,
    includeAssignments: boolean,
  ): CouponResponseDto {
    const assignedUserIds =
      includeAssignments && 'assignments' in coupon
        ? coupon.assignments.map((assignment) => assignment.userId)
        : undefined;

    return {
      code: coupon.code,
      promotionId: coupon.promotionId,
      scope: coupon.scope,
      status: coupon.status,
      usageLimit: coupon.usageLimit,
      perUserUsageLimit: coupon.perUserUsageLimit,
      usageCount: coupon.usageCount,
      createdAt: coupon.createdAt,
      updatedAt: coupon.updatedAt,
      ...(assignedUserIds ? { assignedUserIds } : {}),
    };
  }

  private toNumber(value: Prisma.Decimal | number): number {
    return value instanceof Prisma.Decimal ? value.toNumber() : Number(value);
  }
}
