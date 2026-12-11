import { Body, Controller, Get, Header, Param, Post } from '@nestjs/common';
import { ChargePaymentDto } from '../dto/charge-payment.dto';
import { PaymentRequestsService } from '../services/payment-requests.service';

@Controller('public/payment')
export class PublicPaymentController {
  constructor(private readonly payments: PaymentRequestsService) {}

  @Get(':token')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  get(@Param('token') token: string) {
    return this.payments.getForCustomer(token);
  }

  @Post(':token/charge')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  charge(@Param('token') token: string, @Body() body: ChargePaymentDto) {
    return this.payments.charge(token, body);
  }
}
