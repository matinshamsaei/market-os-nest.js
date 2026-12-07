-- A repeated checkout key is stored with the order so a second in-flight
-- request with the same key fails the insert and rolls back, instead of
-- redeeming the coupon again.
ALTER TABLE "orders" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "orders_userId_idempotencyKey_key" ON "orders"("userId", "idempotencyKey");
