import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CouponScope, CouponStatus, PromotionDiscountType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
} from 'class-validator';

const couponScopes = {
  GLOBAL: 'GLOBAL',
  USER_SPECIFIC: 'USER_SPECIFIC',
} as const;

const couponStatuses = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;

export class CreateCouponDto {
  @ApiProperty({ example: 'SPRING10' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9][A-Z0-9_-]{2,31}$/)
  code: string;

  @ApiPropertyOptional({ enum: couponScopes, example: couponScopes.GLOBAL })
  @IsOptional()
  @IsEnum(couponScopes)
  scope?: CouponScope;

  @ApiPropertyOptional({ enum: couponStatuses, example: couponStatuses.INACTIVE })
  @IsOptional()
  @IsEnum(couponStatuses)
  status?: CouponStatus;

  @ApiPropertyOptional({ example: 100, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  usageLimit?: number | null;

  @ApiPropertyOptional({ example: 1, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  perUserUsageLimit?: number | null;
}

export class UpdateCouponDto extends PartialType(CreateCouponDto) {}

export class AssignCouponDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsUUID()
  @IsNotEmpty()
  userId: string;
}

export class CouponResponseDto {
  @ApiProperty({ example: 'SPRING10' })
  code: string;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  promotionId: string;

  @ApiProperty({ enum: couponScopes, example: couponScopes.GLOBAL })
  scope: CouponScope;

  @ApiProperty({ enum: couponStatuses, example: couponStatuses.ACTIVE })
  status: CouponStatus;

  @ApiPropertyOptional({ example: 100, nullable: true })
  usageLimit: number | null;

  @ApiPropertyOptional({ example: 1, nullable: true })
  perUserUsageLimit: number | null;

  @ApiProperty({ example: 0 })
  usageCount: number;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  createdAt: Date;

  @ApiProperty({ example: '2026-01-02T00:00:00.000Z' })
  updatedAt: Date;

  @ApiPropertyOptional({ type: [String] })
  assignedUserIds?: string[];
}

export class PreviewCouponDto {
  @ApiProperty({ example: 'SPRING10' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9][A-Z0-9_-]{2,31}$/)
  code: string;

  @ApiProperty({ example: 199.99 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  subtotal: number;
}

export class CouponPreviewResponseDto {
  @ApiProperty({ example: 'SPRING10' })
  code: string;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  promotionId: string;

  @ApiProperty({ example: 'Spring Sale' })
  promotionName: string;

  @ApiProperty({ enum: PromotionDiscountType, example: PromotionDiscountType.PERCENT })
  discountType: PromotionDiscountType;

  @ApiProperty({
    example: 10,
    description: 'Promotion rule captured with this quote, such as 10 for 10 percent',
  })
  discountValue: number;

  @ApiProperty({ example: 199.99 })
  subtotal: number;

  @ApiProperty({ example: 20 })
  discount: number;

  @ApiProperty({ example: 179.99 })
  total: number;
}

export class UserCouponResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  userId: string;

  @ApiProperty({ example: 'SPRING10' })
  couponCode: string;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  createdAt: Date;
}
