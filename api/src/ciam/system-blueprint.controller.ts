import { Controller, Get, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SystemBlueprintService } from './system-blueprint.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/roles.guard';
import { resolveClientIp } from '../auth/bot-defense';

@Controller(['v1/system/blueprint', 'api/v1/system/blueprint', 'system/blueprint', 'api/system/blueprint'])
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SYSTEM_ADMIN')
export class SystemBlueprintController {
  constructor(
    private readonly blueprintService: SystemBlueprintService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  async getBlueprint(@Req() req: Request) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
    const data = this.blueprintService.getBlueprint();

    await this.auditService.logAction(
      actor,
      'VIEW_SYSTEM_BLUEPRINT',
      'SystemBlueprint',
      null,
      ip,
      (req.headers['user-agent'] as string) || null,
      { total_sections: data.total_sections, framework_version: data.framework_version },
    );

    await this.auditService.recordTransactionLog({
      category: 'system_blueprint',
      action: 'view_system_blueprint',
      status: 'info',
      ipAddress: ip,
      message: `ผู้ดูแลระบบ '${actor}' เปิดดูเอกสาร System Blueprint`,
      triggeredBy: `user:${actor}`,
      recordsCount: data.total_sections,
      details: { event_code: 'BP-01', total_sections: data.total_sections },
    });

    return data;
  }

  @Get('export')
  async exportBlueprint(@Req() req: Request, @Res() res: Response) {
    const actor = (req as any).user?.username || 'admin';
    const ip = resolveClientIp(req);
    const exported = this.blueprintService.buildExportMarkdown();

    await this.auditService.logAction(
      actor,
      'EXPORT_SYSTEM_BLUEPRINT',
      'SystemBlueprint',
      exported.filename,
      ip,
      (req.headers['user-agent'] as string) || null,
      { filename: exported.filename, total_sections: exported.totalSections },
    );

    await this.auditService.recordTransactionLog({
      category: 'system_blueprint',
      action: 'export_system_blueprint',
      status: 'info',
      ipAddress: ip,
      message: `ผู้ดูแลระบบ '${actor}' ส่งออกเอกสาร System Blueprint (${exported.filename})`,
      triggeredBy: `user:${actor}`,
      recordsCount: exported.totalSections,
      details: { event_code: 'BP-02', filename: exported.filename },
    });

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.content);
  }
}
