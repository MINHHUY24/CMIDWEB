import {
  Body,
  Controller,
  Get,
  Header,
  Patch,
  Post,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PaymentSettingsService } from './payment-settings.service';
import { UpdatePaymentConfigurationDto } from './dto/update-payment-configuration.dto';
import type { ReconciliationProvider } from './payment-configuration';

@Controller('site-settings/payments')
export class PaymentSettingsController {
  constructor(private readonly settings: PaymentSettingsService) {}
  @Get('methods')
  @Header('Cache-Control', 'no-store')
  publicMethods() {
    return this.settings.publicMethods();
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.manage')
  status() {
    return this.settings.status();
  }
  @Patch()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.manage')
  save(
    @Body() input: UpdatePaymentConfigurationDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.settings.save(input, actor);
  }
  @Post('check')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.manage')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  check(
    @Body('provider') provider: ReconciliationProvider,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (!['SEPAY', 'CASSO', 'MANUAL'].includes(provider))
      throw new BadRequestException('Nhà cung cấp không hợp lệ.');
    return this.settings.check(provider, actor);
  }
}
