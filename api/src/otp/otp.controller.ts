import { Controller, Post, Body, BadRequestException, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { OtpService } from './otp.service';
import { enforceEndpointRateLimit } from '../common/api-security';

class RequestOtpDto {
  contact?: string;
  phone?: string;
  channel?: 'sms' | 'email';
}

class VerifyOtpDto {
  contact?: string;
  phone?: string;
  code: string;
}

@Controller('otp')
export class OtpController {
  constructor(private readonly otpService: OtpService) {}

  @Post('request')
  async requestOtp(
    @Body() body: RequestOtpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const contact = body.contact || body.phone;
    if (!contact) {
      throw new BadRequestException('Contact or phone number is required.');
    }
    const normalizedContact = String(contact).trim().toLowerCase();
    enforceEndpointRateLimit(req, res, 'otp_request_ip', 20, 5 * 60_000);
    enforceEndpointRateLimit(req, res, 'otp_request_contact', 5, 5 * 60_000, normalizedContact);
    const channel = body.channel || (contact.includes('@') ? 'email' : 'sms');
    return this.otpService.generateAndSendOtp(contact, channel);
  }

  @Post('verify')
  async verifyOtp(@Body() body: VerifyOtpDto) {
    const contact = body.contact || body.phone;
    if (!contact) {
      throw new BadRequestException('Contact or phone number is required.');
    }
    const isVerified = await this.otpService.verifyOtp(contact, body.code);
    return { success: isVerified };
  }
}
