import {
  CanActivate,
  ExecutionContext,
  Injectable,
  type RawBodyRequest,
  ServiceUnavailableException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

@Injectable()
export class SepayWebhookGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context
      .switchToHttp()
      .getRequest<RawBodyRequest<Request>>();
    const secret = process.env.SEPAY_WEBHOOK_SECRET;
    if (!secret?.trim()) {
      throw new ServiceUnavailableException(
        'SePay Webhook chưa được cấu hình.',
      );
    }
    if (!request.is('application/json')) {
      throw new UnsupportedMediaTypeException('SePay Webhook yêu cầu JSON.');
    }
    const timestamp = request.get('X-SePay-Timestamp');
    const signature = request.get('X-SePay-Signature');
    if (
      !timestamp ||
      !/^[1-9]\d{0,10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
      !signature ||
      !/^sha256=[a-fA-F0-9]{64}$/.test(signature) ||
      !Buffer.isBuffer(request.rawBody)
    ) {
      throw new UnauthorizedException(
        'Chữ ký hoặc timestamp SePay không hợp lệ.',
      );
    }
    const expected = createHmac('sha256', secret)
      .update(timestamp + '.')
      .update(request.rawBody)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) {
      throw new UnauthorizedException('Chữ ký SePay không hợp lệ.');
    }
    return true;
  }
}
