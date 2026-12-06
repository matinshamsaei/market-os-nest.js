import { Injectable } from '@nestjs/common';

import { Prisma, PromotionDiscountType, PromotionStatus } from '@prisma/client';

import type { Coupon, Promotion } from '@prisma/client';

import { PrismaService } from '@/database/prisma/prisma.service';
import { paginate } from '@/shared/pagination';

const couponInclude = {
  assignments: { select: { userId: true } },
} satisfies Prisma.CouponInclude;

const couponWithPromotionInclude = {
  ...couponInclude,
  promotion: true,
} satisfies Prisma.CouponInclude;

export type CouponWithPromotion = Prisma.CouponGetPayload<{
  include: typeof couponWithPromotionInclude;
}>;

export type CouponWithAssignments = Prisma.CouponGetPayload<{ include: typeof couponInclude }>;

export type PromotionWithCoupons = Promotion & { coupons: CouponWithAssignments[] };

@Injectable()
export class PromotionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findPromotions(where: Prisma.PromotionWhereInput, page: number, perPage: number) {
    return paginate(this.prisma.promotion, {
      where,
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      page,
      perPage,
    });
  }

  findPromotionById(id: string): Promise<PromotionWithCoupons | null> {
    return this.prisma.promotion.findUnique({
      where: { id },
      include: {
        coupons: {
          orderBy: { code: 'asc' },
          include: couponInclude,
        },
      },
    });
  }

  createPromotion(data: Prisma.PromotionCreateInput): Promise<Promotion> {
    return this.prisma.promotion.create({ data });
  }

  updatePromotion(id: string, data: Prisma.PromotionUpdateInput): Promise<Promotion> {
    return this.prisma.promotion.update({ where: { id }, data });
  }

  findCouponByCode(
    code: string,
    db?: Prisma.TransactionClient,
  ): Promise<CouponWithPromotion | null> {
    return this.database(db).coupon.findUnique({
      where: { code },
      include: couponWithPromotionInclude,
    });
  }

  countUserRedemptions(
    couponCode: string,
    userId: string,
    db?: Prisma.TransactionClient,
  ): Promise<number> {
    return this.database(db).couponRedemption.count({ where: { couponCode, userId } });
  }

  findRedemptionByOrderId(orderId: string, db?: Prisma.TransactionClient) {
    return this.database(db).couponRedemption.findUnique({ where: { orderId } });
  }

  lockCoupon(db: Prisma.TransactionClient, code: string): Promise<unknown> {
    return db.$queryRaw`
      SELECT code
      FROM coupons
      WHERE code = ${code}
      FOR UPDATE
    `;
  }

  async reserveUsage(db: Prisma.TransactionClient, code: string): Promise<boolean> {
    const rows = await db.$queryRaw<Array<{ code: string }>>`
      UPDATE coupons
      SET "usageCount" = "usageCount" + 1,
          "updatedAt" = NOW()
      WHERE code = ${code}
        AND ("usageLimit" IS NULL OR "usageCount" < "usageLimit")
      RETURNING code
    `;

    return rows.length > 0;
  }

  releaseUsage(db: Prisma.TransactionClient, code: string): Promise<unknown> {
    return db.$queryRaw`
      UPDATE coupons
      SET "usageCount" = "usageCount" - 1,
          "updatedAt" = NOW()
      WHERE code = ${code}
        AND "usageCount" > 0
    `;
  }

  createRedemption(
    db: Prisma.TransactionClient,
    data: {
      couponCode: string;
      userId: string;
      orderId: string;
      promotionId: string;
      promotionNameSnapshot: string;
      discountType: PromotionDiscountType;
      discountValue: number;
      discountAmount: number;
      chargedAmount: number;
    },
  ) {
    return db.couponRedemption.create({ data });
  }

  deleteRedemption(db: Prisma.TransactionClient, id: string) {
    return db.couponRedemption.delete({ where: { id } });
  }

  findCoupon(promotionId: string, code: string): Promise<CouponWithAssignments | null> {
    return this.prisma.coupon.findFirst({
      where: { promotionId, code },
      include: couponInclude,
    });
  }

  async createCoupon(data: Prisma.CouponCreateInput): Promise<Coupon | null> {
    try {
      return await this.prisma.coupon.create({ data });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        return null;
      }

      throw error;
    }
  }

  updateCoupon(
    code: string,
    data: Prisma.CouponUpdateInput,
    clearAssignments: boolean,
  ): Promise<Coupon> {
    return this.prisma.$transaction(async (transaction) => {
      if (clearAssignments) {
        await transaction.userCoupon.deleteMany({ where: { couponCode: code } });
      }

      return transaction.coupon.update({ where: { code }, data });
    });
  }

  findUserById(id: string) {
    return this.prisma.user.findUnique({ where: { id }, select: { id: true } });
  }

  async createAssignment(userId: string, couponCode: string) {
    try {
      return await this.prisma.userCoupon.create({ data: { userId, couponCode } });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        return this.prisma.userCoupon.findUnique({
          where: { userId_couponCode: { userId, couponCode } },
        });
      }

      throw error;
    }
  }

  async deleteAssignment(userId: string, couponCode: string): Promise<boolean> {
    try {
      await this.prisma.userCoupon.delete({
        where: { userId_couponCode: { userId, couponCode } },
      });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return false;
      }

      throw error;
    }
  }

  private database(db?: Prisma.TransactionClient): Prisma.TransactionClient | PrismaService {
    return db ?? this.prisma;
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}

export const activePromotionWhere = (now: Date): Prisma.PromotionWhereInput => ({
  status: PromotionStatus.ACTIVE,
  startsAt: { lte: now },
  expiresAt: { gt: now },
});
