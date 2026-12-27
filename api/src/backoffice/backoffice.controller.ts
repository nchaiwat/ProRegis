import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Res,
  Req,
  Query,
  Param,
  HttpCode,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import type { Response, Request } from 'express';
import { BackofficeService } from './backoffice.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/roles.guard';
import { clampPagination, enforceEndpointRateLimit } from '../common/api-security';

@Controller(['backoffice', 'api/backoffice'])
export class BackofficeController {
  constructor(
    private readonly backofficeService: BackofficeService,
    private readonly auditService: AuditService,
  ) {}

  // -------------------------------------------------------------------------
  // POST /backoffice/generate
  // Restricted to SYSTEM_ADMIN or QR_GENERATOR
  // -------------------------------------------------------------------------
  @Post('generate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'QR_GENERATOR')
  async generateCsv(
    @Body() body: { docNum: string; startSeq: number; quantity: number; preview?: boolean },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    enforceEndpointRateLimit(req, res, 'qr_generate', 15, 60_000);
    const actor = (req as any).user?.username || 'unknown';
    const ipAddress =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      'unknown';

    try {
      const rows = await this.backofficeService.generateBatch(
        actor,
        body.docNum,
        body.startSeq,
        body.quantity,
        ipAddress,
        body.preview,
      );

      if (body.preview) {
        return res.json({ success: true, rows });
      }

      const csvContent = this.backofficeService.buildCsv(rows);

      await this.auditService.recordTransactionLog({
        category: 'spoke_app',
        action: 'export_qr_csv',
        status: 'success',
        eventId: 5602,
        severity: 'LOW',
        ipAddress,
        actorUsername: actor,
        message: `ส่งออกไฟล์ QR Batch CSV: DocNum ${body.docNum} (${body.quantity} ชิ้น)`,
        triggeredBy: `user:${actor}`,
        recordsCount: body.quantity,
        details: { docNum: body.docNum, startSeq: body.startSeq, quantity: body.quantity },
      });

      const filename = `QR_Batch_${body.docNum}_seq${String(body.startSeq).padStart(3, '0')}_qty${body.quantity}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(csvContent, 'utf8'));
    } catch (err) {
      const status = typeof err.getStatus === 'function' ? err.getStatus() : 400;
      const message = err.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์';
      return res.status(status).json({
        statusCode: status,
        message: message,
        error: err.name || 'Bad Request',
      });
    }
  }

  // -------------------------------------------------------------------------
  // POST /backoffice/decrypt  (ใช้ฝั่ง Registration — ถอดรหัส Token)
  // -------------------------------------------------------------------------
  @Post('decrypt')
  @HttpCode(200)
  decryptToken(@Body() body: { token: string }) {
    const result = this.backofficeService.decryptToken(body.token);
    if (!result) {
      return { success: false, error: 'Invalid or tampered QR token' };
    }
    return { success: true, docNum: result.docNum, seqNum: result.seqNum };
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/logs?limit=50 - Restricted to SYSTEM_ADMIN
  // -------------------------------------------------------------------------
  @Get('logs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async getLogs(@Query('limit') limit?: string) {
    const parsedLimit = clampPagination(limit, 100, 1, 500);
    const logs = await this.backofficeService.getLogs(parsedLimit);
    return { logs };
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/auth-logs?limit=100 - Restricted to SYSTEM_ADMIN
  // -------------------------------------------------------------------------
  @Get('auth-logs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async getAuthLogs(@Query('limit') limit?: string) {
    const parsedLimit = clampPagination(limit, 100, 1, 500);
    const logs = await this.backofficeService.getAuthLogs(parsedLimit);
    return { logs };
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/ui-config - Lightweight UI mode config for all backoffice roles
  // -------------------------------------------------------------------------
  @Get('ui-config')
  @UseGuards(JwtAuthGuard)
  async getUiConfig() {
    const qrMode = await this.backofficeService.getSettingValue('QR_CODE_MODE', 'STATIC');
    return { success: true, qrMode };
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/next-sequence?docNum=xxx
  // -------------------------------------------------------------------------
  @Get('next-sequence')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'QR_GENERATOR')
  async getNextSequence(@Query('docNum') docNum: string) {
    if (!docNum || !/^\d{9}$/.test(docNum)) {
      return { success: false, error: 'DocNum ต้องเป็นตัวเลข 9 หลัก' };
    }
    const nextSeq = await this.backofficeService.getNextSequence(docNum);
    return { success: true, nextSeq };
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/dashboard-summary?startDate=xxx&endDate=yyy
  // -------------------------------------------------------------------------
  @Get('dashboard-summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'CRM_MANAGER')
  async getDashboardSummary(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const summary = await this.backofficeService.getDashboardSummary(startDate, endDate);
    return { success: true, summary };
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/production-tracker
  // -------------------------------------------------------------------------
  @Get('production-tracker')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'QR_GENERATOR', 'CRM_MANAGER')
  async getProductionTracker(@Query('mode') mode?: 'STATIC' | 'DYNAMIC') {
    const data = await this.backofficeService.getProductionTrackerList(mode);
    return { success: true, data };
  }

  // -------------------------------------------------------------------------
  // POST /backoffice/check-product
  // -------------------------------------------------------------------------
  @Post('check-product')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'QR_GENERATOR', 'CRM_MANAGER', 'IMAGE_EDITOR')
  async checkProduct(@Body() body: { token?: string; label?: string; registrationId?: string }) {
    return this.backofficeService.checkProduct(body.token, body.label, body.registrationId);
  }

  @Post('upload-image')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'IMAGE_EDITOR')
  async uploadProductImage(@Body() body: { itemCode: string; imageBase64: string }) {
    return this.backofficeService.uploadProductImage(body.itemCode, body.imageBase64);
  }

  @Get('custom-images')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'IMAGE_EDITOR')
  async getCustomImages() {
    return this.backofficeService.getCustomImages();
  }

  @Delete('product-image/:itemCode')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'IMAGE_EDITOR')
  async deleteProductImage(@Param('itemCode') itemCode: string) {
    return this.backofficeService.deleteProductImage(itemCode);
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/lot-summary/:docNum
  // -------------------------------------------------------------------------
  @Get('lot-summary/:docNum')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN', 'QR_GENERATOR', 'CRM_MANAGER', 'IMAGE_EDITOR')
  async getLotSummary(@Param('docNum') docNum: string) {
    return this.backofficeService.getLotSummary(docNum);
  }

  // -------------------------------------------------------------------------
  // GET /backoffice/settings - Restricted to SYSTEM_ADMIN
  // -------------------------------------------------------------------------
  @Get('settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async getSettings() {
    return this.backofficeService.getSystemSettings();
  }

  // -------------------------------------------------------------------------
  // POST /backoffice/settings - Restricted to SYSTEM_ADMIN
  // -------------------------------------------------------------------------
  @Post('settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async updateSettings(@Body() body: { key: string; value: string }, @Req() req: Request) {
    if (!body.key || body.value === undefined || body.value === null) {
      throw new BadRequestException('Key and Value are required');
    }
    await this.backofficeService.updateSystemSetting(body.key, body.value);
    const actor = (req as any).user?.username || 'admin';
    const ipAddress =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      null;
    await this.auditService.recordTransactionLog({
      category: 'system_setting',
      action: 'update_system_setting',
      status: 'success',
      eventId: 4719,
      severity: 'MEDIUM',
      ipAddress,
      actorUsername: actor,
      message: `แก้ไขการตั้งค่าระบบทั่วไป: ${body.key}`,
      triggeredBy: `user:${actor}`,
      details: { key: body.key },
    });
    return { success: true };
  }

  @Post('settings/test-email')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async testEmailSettings(
    @Body() body: {
      smtpHost: string;
      smtpPort: string;
      smtpSecure: string;
      smtpUser: string;
      smtpPass: string;
      smtpFromName: string;
      smtpFromEmail: string;
      testEmail: string;
      subject?: string;
      bodyTemplate?: string;
    },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    enforceEndpointRateLimit(req, res, 'test_email', 10, 60_000);
    return this.backofficeService.testSmtpSetting(body);
  }

  // -------------------------------------------------------------------------
  // POST /backoffice/clear-test-data - Restricted to SYSTEM_ADMIN
  // -------------------------------------------------------------------------
  @Post('clear-test-data')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SYSTEM_ADMIN')
  async clearTestData(@Body() body: { tables?: string[] } | undefined, @Req() req: Request) {
    await this.backofficeService.clearTestData(body?.tables);
    const actor = (req as any).user?.username || 'admin';
    const ipAddress =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      null;
    await this.auditService.recordTransactionLog({
      category: 'spoke_app',
      action: 'clear_test_data',
      status: 'warning',
      eventId: 5603,
      severity: 'HIGH',
      ipAddress,
      actorUsername: actor,
      message: `ล้างข้อมูลการทดสอบในฐานข้อมูล`,
      triggeredBy: `user:${actor}`,
      details: { tables: body?.tables && body.tables.length > 0 ? body.tables : 'all_allowed' },
    });
    return { success: true, message: 'ล้างข้อมูลการทดสอบที่เลือกเรียบร้อยแล้ว' };
  }
}

