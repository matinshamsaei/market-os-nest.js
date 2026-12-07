import { CouponStatus, OrderStatus, PromotionStatus, UserRole } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';

import { PrismaService } from '../src/database/prisma/prisma.service';

import { authHeader, httpRequest, registerUser, uniqueEmail } from './helpers/auth.helper';
import type { AuthResponse } from './helpers/auth.helper';
import { addToCart, setProductInventory } from './helpers/cart.helper';
import { cleanupMarketplace } from './helpers/db.helper';
import { createTestApp } from './helpers/app.helper';
import { checkout } from './helpers/orders.helper';
import { createProduct, publishProduct } from './helpers/products.helper';
import { depositToWallet, getWallet } from './helpers/wallet.helper';

describe('Promotions and coupons (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await cleanupMarketplace(prisma);
    await app.close();
  });

  beforeEach(async () => {
    await cleanupMarketplace(prisma);
  });

  async function seedProduct(price: number) {
    const vendor = await registerUser(
      app,
      uniqueEmail('vendor-promo'),
      'password123',
      UserRole.VENDOR,
    );
    const product = await createProduct(app, vendor.token, {
      title: 'Promo Phone',
      description: 'A phone for coupon tests',
      price,
    });
    await setProductInventory(app, vendor.token, product.id, 10);
    await publishProduct(app, vendor.token, product.id);
    return product;
  }

  async function registerCustomer(): Promise<AuthResponse> {
    return registerUser(app, uniqueEmail('customer-promo'), 'password123', UserRole.CUSTOMER);
  }

  async function createActiveCoupon(input: {
    code: string;
    discount: number;
    discountType: 'PERCENT' | 'FIXED';
    usageLimit?: number;
    perUserUsageLimit?: number;
    scope?: 'GLOBAL' | 'USER_SPECIFIC';
  }) {
    const admin = await registerUser(
      app,
      uniqueEmail('admin-promo'),
      'password123',
      UserRole.ADMIN,
    );
    const promotion = await httpRequest(app)
      .post('/promotions')
      .set(authHeader(admin.token))
      .send({
        name: 'November Sale',
        discount: input.discount,
        discountType: input.discountType,
        status: PromotionStatus.ACTIVE,
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      })
      .expect(201);

    await httpRequest(app)
      .post(`/promotions/${promotion.body.id}/coupons`)
      .set(authHeader(admin.token))
      .send({
        code: input.code,
        scope: input.scope ?? 'GLOBAL',
        status: CouponStatus.ACTIVE,
        usageLimit: input.usageLimit,
        perUserUsageLimit: input.perUserUsageLimit,
      })
      .expect(201);

    return { admin, promotionId: promotion.body.id as string };
  }

  it('charges the discounted total for a percentage coupon', async () => {
    const customer = await registerCustomer();
    const product = await seedProduct(200);
    await createActiveCoupon({ code: 'TENOFF', discount: 10, discountType: 'PERCENT' });
    await depositToWallet(app, customer.token, 500);
    await addToCart(app, customer.token, { productId: product.id, quantity: 1 });

    const preview = await httpRequest(app)
      .post('/promotions/preview')
      .set(authHeader(customer.token))
      .send({ code: 'tenoff', subtotal: 200 })
      .expect(201);

    expect(preview.body).toMatchObject({ code: 'TENOFF', discount: 20, total: 180 });

    const order = await checkout(app, customer.token, undefined, 'TENOFF');
    const wallet = await getWallet(app, customer.token);

    expect(order).toMatchObject({
      status: OrderStatus.PAID,
      subTotal: 200,
      discountAmount: 20,
      discountType: 'PERCENT',
      discountValue: 10,
      total: 180,
      couponCode: 'TENOFF',
    });
    expect(wallet.balance).toBe(320);
  });

  it('stops a second concurrent checkout from exceeding the usage limit', async () => {
    const firstCustomer = await registerCustomer();
    const secondCustomer = await registerCustomer();
    const product = await seedProduct(100);
    await createActiveCoupon({
      code: 'ONCE',
      discount: 10,
      discountType: 'FIXED',
      usageLimit: 1,
    });

    await depositToWallet(app, firstCustomer.token, 200);
    await depositToWallet(app, secondCustomer.token, 200);
    await addToCart(app, firstCustomer.token, { productId: product.id, quantity: 1 });
    await addToCart(app, secondCustomer.token, { productId: product.id, quantity: 1 });

    const [first, second] = await Promise.all([
      httpRequest(app)
        .post('/orders/checkout')
        .set(authHeader(firstCustomer.token))
        .send({ couponCode: 'ONCE' }),
      httpRequest(app)
        .post('/orders/checkout')
        .set(authHeader(secondCustomer.token))
        .send({ couponCode: 'ONCE' }),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 400]);

    const coupon = await prisma.coupon.findUnique({ where: { code: 'ONCE' } });
    const redemptions = await prisma.couponRedemption.count({ where: { couponCode: 'ONCE' } });
    const paidWithCoupon = [first, second].find((response) => response.status === 201);
    const rejected = [first, second].find((response) => response.status === 400);

    expect(coupon?.usageCount).toBe(1);
    expect(redemptions).toBe(1);
    expect(paidWithCoupon?.body.total).toBe(90);
    expect(rejected?.body.message).toBe('Coupon usage limit has been reached');

    const rejectedCustomer = rejected === first ? firstCustomer : secondCustomer;
    const rejectedWallet = await getWallet(app, rejectedCustomer.token);
    expect(rejectedWallet.balance).toBe(200);
  });

  it('returns the coupon use when the discounted order is cancelled', async () => {
    const firstCustomer = await registerCustomer();
    const secondCustomer = await registerCustomer();
    const product = await seedProduct(100);
    await createActiveCoupon({
      code: 'REUSE',
      discount: 25,
      discountType: 'FIXED',
      usageLimit: 1,
    });

    await depositToWallet(app, firstCustomer.token, 200);
    await depositToWallet(app, secondCustomer.token, 200);
    await addToCart(app, firstCustomer.token, { productId: product.id, quantity: 1 });
    await addToCart(app, secondCustomer.token, { productId: product.id, quantity: 1 });

    const order = await checkout(app, firstCustomer.token, undefined, 'REUSE');
    await httpRequest(app)
      .patch(`/orders/${order.id}/cancel`)
      .set(authHeader(firstCustomer.token))
      .expect(200);

    const reused = await checkout(app, secondCustomer.token, undefined, 'REUSE');
    const coupon = await prisma.coupon.findUnique({ where: { code: 'REUSE' } });

    expect(reused.total).toBe(75);
    expect(coupon?.usageCount).toBe(1);
  });

  it('keeps the purchase discount after the promotion changes and refunds the amount paid', async () => {
    const customer = await registerCustomer();
    const product = await seedProduct(200);
    const { admin, promotionId } = await createActiveCoupon({
      code: 'EDITME',
      discount: 10,
      discountType: 'PERCENT',
    });

    await depositToWallet(app, customer.token, 500);
    await addToCart(app, customer.token, { productId: product.id, quantity: 1 });

    const order = await checkout(app, customer.token, undefined, 'EDITME');

    await httpRequest(app)
      .patch(`/promotions/${promotionId}`)
      .set(authHeader(admin.token))
      .send({ discount: 50 })
      .expect(200);

    const history = await httpRequest(app)
      .get(`/orders/${order.id}`)
      .set(authHeader(customer.token))
      .expect(200);

    expect(history.body).toMatchObject({
      subTotal: 200,
      discountAmount: 20,
      discountType: 'PERCENT',
      discountValue: 10,
      total: 180,
    });

    await httpRequest(app)
      .post(`/orders/${order.id}/refund`)
      .set(authHeader(admin.token))
      .expect(201);

    const wallet = await getWallet(app, customer.token);
    expect(wallet.balance).toBe(500);

    const redemption = await prisma.couponRedemption.findUnique({ where: { orderId: order.id } });
    expect(redemption).toBeNull();
  });
});
