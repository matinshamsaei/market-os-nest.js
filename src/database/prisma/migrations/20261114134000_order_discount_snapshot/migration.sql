-- Purchase-time discount terms. These columns are a snapshot and are not
-- updated when the source promotion is edited.
ALTER TABLE "orders" ADD COLUMN "promotionId" TEXT,
ADD COLUMN "promotionNameSnapshot" TEXT,
ADD COLUMN "discountType" "PromotionDiscountType",
ADD COLUMN "discountValue" DOUBLE PRECISION;

ALTER TABLE "coupon_redemptions" ADD COLUMN "promotionId" TEXT,
ADD COLUMN "promotionNameSnapshot" TEXT,
ADD COLUMN "discountType" "PromotionDiscountType",
ADD COLUMN "discountValue" DOUBLE PRECISION,
ADD COLUMN "discountAmount" DOUBLE PRECISION,
ADD COLUMN "chargedAmount" DOUBLE PRECISION;
