import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import type { TokenPayload } from '@/shared/types';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

import {
  AssignCouponDto,
  CouponPreviewResponseDto,
  CouponResponseDto,
  CreateCouponDto,
  CreatePromotionDto,
  GetPromotionsQueryDto,
  PaginatedPromotionsResponseDto,
  PreviewCouponDto,
  PromotionResponseDto,
  UpdateCouponDto,
  UpdatePromotionDto,
  UserCouponResponseDto,
} from './dto';
import { PromotionsService } from './promotions.service';

@ApiTags('promotions')
@ApiBearerAuth()
@Controller('promotions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.CUSTOMER)
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get()
  @ApiOperation({ summary: 'List promotions visible to the current user' })
  @ApiOkResponse({ type: PaginatedPromotionsResponseDto })
  getPromotions(@CurrentUser() user: TokenPayload, @Query() query: GetPromotionsQueryDto) {
    return this.promotionsService.getPromotions(user, query);
  }

  @Post('preview')
  @ApiOperation({ summary: 'Preview the discount a coupon applies to an amount' })
  @ApiCreatedResponse({ type: CouponPreviewResponseDto })
  previewCoupon(@CurrentUser() user: TokenPayload, @Body() body: PreviewCouponDto) {
    return this.promotionsService.previewCoupon(user, body);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a promotion' })
  @ApiCreatedResponse({ type: PromotionResponseDto })
  createPromotion(@Body() body: CreatePromotionDto) {
    return this.promotionsService.createPromotion(body);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a promotion and the coupons the current user can see' })
  @ApiParam({ name: 'id', description: 'Promotion id' })
  @ApiOkResponse({ type: PromotionResponseDto })
  getPromotion(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: TokenPayload) {
    return this.promotionsService.getPromotion(id, user);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update a promotion' })
  @ApiParam({ name: 'id', description: 'Promotion id' })
  @ApiOkResponse({ type: PromotionResponseDto })
  updatePromotion(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePromotionDto) {
    return this.promotionsService.updatePromotion(id, body);
  }

  @Post(':id/coupons')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a coupon for a promotion' })
  @ApiParam({ name: 'id', description: 'Promotion id' })
  @ApiCreatedResponse({ type: CouponResponseDto })
  createCoupon(@Param('id', ParseUUIDPipe) id: string, @Body() body: CreateCouponDto) {
    return this.promotionsService.createCoupon(id, body);
  }

  @Patch(':id/coupons/:code')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update a coupon' })
  @ApiParam({ name: 'id', description: 'Promotion id' })
  @ApiParam({ name: 'code', description: 'Coupon code' })
  @ApiOkResponse({ type: CouponResponseDto })
  updateCoupon(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('code') code: string,
    @Body() body: UpdateCouponDto,
  ) {
    return this.promotionsService.updateCoupon(id, code.trim().toUpperCase(), body);
  }

  @Post(':id/coupons/:code/assignments')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Assign a user-specific coupon to a user' })
  @ApiParam({ name: 'id', description: 'Promotion id' })
  @ApiParam({ name: 'code', description: 'Coupon code' })
  @ApiCreatedResponse({ type: UserCouponResponseDto })
  assignCoupon(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('code') code: string,
    @Body() body: AssignCouponDto,
  ) {
    return this.promotionsService.assignCoupon(id, code.trim().toUpperCase(), body);
  }

  @Delete(':id/coupons/:code/assignments/:userId')
  @Roles(UserRole.ADMIN)
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a coupon assignment' })
  @ApiParam({ name: 'id', description: 'Promotion id' })
  @ApiParam({ name: 'code', description: 'Coupon code' })
  @ApiParam({ name: 'userId', description: 'User id' })
  @ApiNoContentResponse()
  removeCouponAssignment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('code') code: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.promotionsService.removeCouponAssignment(id, code.trim().toUpperCase(), userId);
  }
}
