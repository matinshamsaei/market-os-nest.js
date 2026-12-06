import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus, PromotionDiscountType } from '@prisma/client';

export class OrderItemResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440001' })
  orderId: string;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440002' })
  productId: string;

  @ApiProperty({ example: 'Wireless Mouse' })
  productTitleSnapshot: string;

  @ApiProperty({ example: 29.99 })
  productPriceSnapshot: number;

  @ApiProperty({ example: 2 })
  quantity: number;
}

export class OrderResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440001' })
  userId: string;

  @ApiProperty({ enum: OrderStatus, example: OrderStatus.PENDING })
  status: OrderStatus;

  @ApiProperty({ example: 59.98 })
  total: number;

  @ApiProperty({ example: 59.98 })
  subTotal: number;

  @ApiProperty({ example: 0 })
  discountAmount: number;

  @ApiPropertyOptional({ example: 'SPRING10', nullable: true })
  couponCode?: string | null;

  @ApiPropertyOptional({ example: '550e8400-e29b-41d4-a716-446655440003', nullable: true })
  promotionId?: string | null;

  @ApiPropertyOptional({ example: 'Spring Sale', nullable: true })
  promotionNameSnapshot?: string | null;

  @ApiPropertyOptional({ enum: PromotionDiscountType, nullable: true })
  discountType?: PromotionDiscountType | null;

  @ApiPropertyOptional({
    example: 10,
    nullable: true,
    description: 'Discount rule captured at purchase. Editing the promotion does not change this.',
  })
  discountValue?: number | null;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  createdAt: Date;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  updatedAt: Date;

  @ApiPropertyOptional({ type: [OrderItemResponseDto] })
  orderItems?: OrderItemResponseDto[];
}
