import { Module } from '@nestjs/common';
import { PosApiKeyGuard } from '../common/pos-api-key.guard';
import { CredixClient } from './credix/credix-client.service';
import { CredixCrypto } from './credix/credix-crypto';
import { PaymentEmailService } from './email/payment-email.service';
import { PaymentRequestsController } from './controllers/payment-requests.controller';
import { PublicPaymentController } from './controllers/public-payment.controller';
import { PaymentRequestsService } from './services/payment-requests.service';

@Module({
  controllers: [PaymentRequestsController, PublicPaymentController],
  providers: [PaymentRequestsService, PosApiKeyGuard, CredixClient, CredixCrypto, PaymentEmailService],
})
export class PaymentRequestsModule {}
