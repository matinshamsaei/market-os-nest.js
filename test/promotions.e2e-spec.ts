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
    status?: 'ACTIVE' | 'INACTIVE';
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
        status: input.status ?? CouponStatus.ACTIVE,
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

  it('charges a fixed discount and caps a discount that exceeds the subtotal', async () => {
    const customer = await registerCustomer();
    const fixedProduct = await seedProduct(100);
    await createActiveCoupon({ code: 'FIFTEEN', discount: 15, discountType: 'FIXED' });
    await depositToWallet(app, customer.token, 100);
    await addToCart(app, customer.token, { productId: fixedProduct.id, quantity: 1 });

    const fixed = await checkout(app, customer.token, undefined, 'FIFTEEN');
    expect(fixed).toMatchObject({ subTotal: 100, discountAmount: 15, total: 85 });

    const coveredProduct = await seedProduct(40);
    await createActiveCoupon({ code: 'TOOBIG', discount: 50, discountType: 'FIXED' });
    await addToCart(app, customer.token, { productId: coveredProduct.id, quantity: 1 });

    const covered = await checkout(app, customer.token, undefined, 'TOOBIG');
    const wallet = await getWallet(app, customer.token);

    expect(covered).toMatchObject({ subTotal: 40, discountAmount: 40, total: 0 });
    expect(wallet.balance).toBe(15);
  });

  it('rejects an unknown, inactive, or expired coupon without consuming usage', async () => {
    const customer = await registerCustomer();
    const product = await seedProduct(100);
    await depositToWallet(app, customer.token, 200);
    await addToCart(app, customer.token, { productId: product.id, quantity: 1 });

    const missing = await httpRequest(app)
      .post('/orders/checkout')
      .set(authHeader(customer.token))
      .send({ couponCode: 'MISSING' })
      .expect(404);
    expect(missing.body.message).toBe('Coupon not found');

    await createActiveCoupon({
      code: 'PAUSED',
      discount: 10,
      discountType: 'FIXED',
      status: 'INACTIVE',
    });
    const inactive = await httpRequest(app)
      .post('/orders/checkout')
      .set(authHeader(customer.token))
      .send({ couponCode: 'PAUSED' })
      .expect(400);
    expect(inactive.body.message).toBe('Coupon is not active');

    const { admin, promotionId } = await createActiveCoupon({
      code: 'ENDED',
      discount: 10,
      discountType: 'FIXED',
    });
    await httpRequest(app)
      .patch(`/promotions/${promotionId}`)
      .set(authHeader(admin.token))
      .send({ status: PromotionStatus.INACTIVE })
      .expect(200);

    const inactivePromotion = await httpRequest(app)
      .post('/orders/checkout')
      .set(authHeader(customer.token))
      .send({ couponCode: 'ENDED' })
      .expect(400);
    expect(inactivePromotion.body.message).toBe('Promotion is not active');

    const expired = await createActiveCoupon({
      code: 'OLD',
      discount: 10,
      discountType: 'FIXED',
    });
    await httpRequest(app)
      .patch(`/promotions/${expired.promotionId}`)
      .set(authHeader(expired.admin.token))
      .send({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .expect(200);

    const expiredCheckout = await httpRequest(app)
      .post('/orders/checkout')
      .set(authHeader(customer.token))
      .send({ couponCode: 'OLD' })
      .expect(400);
    expect(expiredCheckout.body.message).toBe('Promotion is not active');

    const wallet = await getWallet(app, customer.token);
    const redemptions = await prisma.couponRedemption.count();
    expect(wallet.balance).toBe(200);
    expect(redemptions).toBe(0);
  });

  it('stops a customer from redeeming a coupon more than their personal limit', async () => {
    const customer = await registerCustomer();
    const product = await seedProduct(100);
    await createActiveCoupon({
      code: 'MINE',
      discount: 10,
      discountType: 'FIXED',
      usageLimit: 5,
      perUserUsageLimit: 1,
    });
    await depositToWallet(app, customer.token, 500);
    await addToCart(app, customer.token, { productId: product.id, quantity: 1 });

    const [first, second] = await Promise.all([
      httpRequest(app)
        .post('/orders/checkout')
        .set(authHeader(customer.token))
        .send({ couponCode: 'MINE' }),
      httpRequest(app)
        .post('/orders/checkout')
        .set(authHeader(customer.token))
        .send({ couponCode: 'MINE' }),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 400]);
    const rejected = [first, second].find((response) => response.status === 400);
    expect(rejected?.body.message).toBe(
      'You have already used this coupon the maximum number of times',
    );

    const coupon = await prisma.coupon.findUnique({ where: { code: 'MINE' } });
    const redemptions = await prisma.couponRedemption.count({ where: { couponCode: 'MINE' } });
    const wallet = await getWallet(app, customer.token);

    expect(coupon?.usageCount).toBe(1);
    expect(redemptions).toBe(1);
    expect(wallet.balance).toBe(410);
  });

  it('does not consume a coupon when checkout rolls back', async () => {
    const customer = await registerCustomer();
    const product = await seedProduct(100);
    await createActiveCoupon({ code: 'KEEP', discount: 10, discountType: 'FIXED' });
    await depositToWallet(app, customer.token, 20);
    await addToCart(app, customer.token, { productId: product.id, quantity: 1 });

    const failed = await httpRequest(app)
      .post('/orders/checkout')
      .set(authHeader(customer.token))
      .send({ couponCode: 'KEEP' })
      .expect(400);
    expect(failed.body.message).toBe('Insufficient wallet balance');

    const coupon = await prisma.coupon.findUnique({ where: { code: 'KEEP' } });
    const redemptions = await prisma.couponRedemption.count({ where: { couponCode: 'KEEP' } });
    const wallet = await getWallet(app, customer.token);

    expect(coupon?.usageCount).toBe(0);
    expect(redemptions).toBe(0);
    expect(wallet.balance).toBe(20);
  });

  it('redeems a coupon once when the same checkout key is sent twice', async () => {
    const customer = await registerCustomer();
    const product = await seedProduct(100);
    await createActiveCoupon({ code: 'ONCEKEY', discount: 10, discountType: 'FIXED' });
    await depositToWallet(app, customer.token, 200);
    await addToCart(app, customer.token, { productId: product.id, quantity: 1 });

    const [first, second] = await Promise.all([
      checkout(app, customer.token, 'same-checkout', 'ONCEKEY'),
      checkout(app, customer.token, 'same-checkout', 'ONCEKEY'),
    ]);

    expect(first.id).toBe(second.id);
    expect(first.total).toBe(90);

    const coupon = await prisma.coupon.findUnique({ where: { code: 'ONCEKEY' } });
    const redemptions = await prisma.couponRedemption.count({ where: { couponCode: 'ONCEKEY' } });
    const wallet = await getWallet(app, customer.token);

    expect(coupon?.usageCount).toBe(1);
    expect(redemptions).toBe(1);
    expect(wallet.balance).toBe(110);

    const retried = await checkout(app, customer.token, 'same-checkout', 'ONCEKEY');
    expect(retried.id).toBe(first.id);
    expect((await getWallet(app, customer.token)).balance).toBe(110);
  });
});
