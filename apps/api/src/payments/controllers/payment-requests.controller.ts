import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PosApiKeyGuard } from '../../common/pos-api-key.guard';
import { CreatePaymentRequestDto } from '../dto/create-payment-request.dto';
import { PaymentRequestsService } from '../services/payment-requests.service';

@Controller('payment-requests')
@UseGuards(PosApiKeyGuard)
export class PaymentRequestsController {
  constructor(private readonly payments: PaymentRequestsService) {}

  @Post()
  create(
    @Body() body: CreatePaymentRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.payments.create(body, idempotencyKey ?? '');
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.payments.getForStaff(id);
  }

  @Post(':id/resend')
  resend(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.payments.resend(id);
  }

  @Post(':id/cancel')
  cancel(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.payments.cancel(id);
  }

  @Post(':id/reverse')
  reverse(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.payments.reverse(id);
  }
}

