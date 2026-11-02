import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { Module } from '@nestjs/common';

import { PrismaModule } from './database/prisma/prisma.module';

import { InventoryModule } from './modules/inventory/inventory.module';
import { ProductsModule } from './modules/products/products.module';
import { OrdersModule } from './modules/orders/orders.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UsersModule } from './modules/users/users.module';
import { CartModule } from './modules/cart/cart.module';
import { AuthModule } from './modules/auth/auth.module';
import { EventsModule } from './modules/events/events.module';
import { PromotionsModule } from './modules/promotions/promotions.module';

import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    InventoryModule,
    ProductsModule,
    OrdersModule,
    WalletModule,
    PaymentsModule,
    NotificationsModule,
    UsersModule,
    CartModule,
    AuthModule,
    EventsModule,
    PromotionsModule,

    PrismaModule,
    ScheduleModule.forRoot(),

    ConfigModule.forRoot({
      isGlobal: true,
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
