import type { Request, Response } from 'express';
import { SystemBlueprintService } from './system-blueprint.service';
import { AuditService } from '../audit/audit.service';
export declare class SystemBlueprintController {
    private readonly blueprintService;
    private readonly auditService;
    constructor(blueprintService: SystemBlueprintService, auditService: AuditService);
    getBlueprint(req: Request): Promise<{
        application: string;
        framework_version: string;
        last_updated_at: string | null;
        total_sections: number;
        sections: import("./system-blueprint.service").BlueprintSection[];
    }>;
    exportBlueprint(req: Request, res: Response): Promise<void>;
}
