import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { PromotionDiscountType, PromotionStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

import { PaginationMetaDto, PaginationQueryParamsDto } from '@/shared/pagination';

export class GetPromotionsQueryDto extends PaginationQueryParamsDto {
  @ApiPropertyOptional({ enum: PromotionStatus, example: PromotionStatus.ACTIVE })
  @IsOptional()
  @IsEnum(PromotionStatus)
  status?: PromotionStatus;
}

export class CreatePromotionDto {
  @ApiProperty({ example: 'Spring Sale', maxLength: 128 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name: string;

  @ApiPropertyOptional({ example: 'Ten percent off the order.', maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty({ example: 10 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  discount: number;

  @ApiProperty({ enum: PromotionDiscountType, example: PromotionDiscountType.PERCENT })
  @IsEnum(PromotionDiscountType)
  discountType: PromotionDiscountType;

  @ApiPropertyOptional({ enum: PromotionStatus, example: PromotionStatus.DRAFT })
  @IsOptional()
  @IsEnum(PromotionStatus)
  status?: PromotionStatus;

  @ApiPropertyOptional({ example: '2026-01-01T00:00:00.000Z' })
  @IsOptional()
  @IsDate()
  @Type(() => Date)
  startsAt?: Date;

  @ApiProperty({ example: '2026-02-01T00:00:00.000Z' })
  @IsDate()
  @Type(() => Date)
  expiresAt: Date;
}

export class UpdatePromotionDto extends PartialType(CreatePromotionDto) {}

export class PromotionResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: 'Spring Sale' })
  name: string;

  @ApiPropertyOptional({ example: 'Ten percent off the order.', nullable: true })
  description: string | null;

  @ApiProperty({ example: 10 })
  discount: number;

  @ApiProperty({ enum: PromotionDiscountType, example: PromotionDiscountType.PERCENT })
  discountType: PromotionDiscountType;

  @ApiProperty({ enum: PromotionStatus, example: PromotionStatus.ACTIVE })
  status: PromotionStatus;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  startsAt: Date;

  @ApiProperty({ example: '2026-02-01T00:00:00.000Z' })
  expiresAt: Date;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  createdAt: Date;

  @ApiProperty({ example: '2026-01-02T00:00:00.000Z' })
  updatedAt: Date;
}

export class PaginatedPromotionsResponseDto {
  @ApiProperty({ type: [PromotionResponseDto] })
  data: PromotionResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta: PaginationMetaDto;
}
