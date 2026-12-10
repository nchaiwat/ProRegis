"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemBlueprintService = void 0;
const common_1 = require("@nestjs/common");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const ciam_service_1 = require("./ciam.service");
let SystemBlueprintService = class SystemBlueprintService {
    resolveBlueprintDir() {
        const candidates = [
            path.join(process.cwd(), 'docs', 'blueprint'),
            path.join(process.cwd(), '..', 'docs', 'blueprint'),
            '/app/docs/blueprint',
            path.resolve(__dirname, '..', '..', '..', 'docs', 'blueprint'),
            path.resolve(__dirname, '..', '..', '..', '..', 'docs', 'blueprint'),
        ];
        for (const dir of candidates) {
            try {
                if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
                    return dir;
                }
            }
            catch {
            }
        }
        throw new common_1.NotFoundException('ไม่พบโฟลเดอร์เอกสาร System Blueprint (docs/blueprint)');
    }
    extractTitle(filename, content) {
        const firstHeading = content
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find((l) => l.startsWith('# '));
        if (firstHeading) {
            return firstHeading.replace(/^#\s+/, '').trim();
        }
        return filename.replace(/\.md$/i, '');
    }
    getBlueprint() {
        const dir = this.resolveBlueprintDir();
        const files = fs
            .readdirSync(dir)
            .filter((f) => f.endsWith('.md') && !f.includes('..') && !f.includes('/') && !f.includes('\\'))
            .sort();
        if (files.length === 0) {
            throw new common_1.NotFoundException('ไม่พบไฟล์เอกสาร .md ใน docs/blueprint');
        }
        let latestMtimeMs = 0;
        const sections = files.map((filename) => {
            const safeName = path.basename(filename);
            const fullPath = path.join(dir, safeName);
            const stat = fs.statSync(fullPath);
            const content = fs.readFileSync(fullPath, 'utf8');
            if (stat.mtimeMs > latestMtimeMs) {
                latestMtimeMs = stat.mtimeMs;
            }
            const lineCount = content.split(/\r?\n/).length;
            return {
                id: safeName.replace(/\.md$/i, ''),
                filename: safeName,
                title: this.extractTitle(safeName, content),
                content,
                line_count: lineCount,
                has_mermaid: /```mermaid\b/i.test(content),
                updated_at: stat.mtime.toISOString(),
            };
        });
        return {
            application: 'ProRegis',
            framework_version: ciam_service_1.CIAM_FRAMEWORK_VERSION,
            last_updated_at: latestMtimeMs ? new Date(latestMtimeMs).toISOString() : null,
            total_sections: sections.length,
            sections,
        };
    }
    buildExportMarkdown() {
        const blueprint = this.getBlueprint();
        const now = new Date();
        const dateStamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        const header = [
            `# ProRegis — Complete System Blueprint`,
            ``,
            `- **Application:** ${blueprint.application}`,
            `- **Central IAM Framework Version:** ${blueprint.framework_version}`,
            `- **Generated At:** ${now.toISOString()}`,
            `- **Total Sections:** ${blueprint.total_sections}`,
            ``,
            `---`,
            ``,
        ].join('\n');
        const body = blueprint.sections.map((s) => s.content.trim()).join('\n\n---\n\n');
        return {
            filename: `PROREGIS_SYSTEM_BLUEPRINT_${dateStamp}.md`,
            content: `${header}${body}\n`,
            totalSections: blueprint.total_sections,
        };
    }
};
exports.SystemBlueprintService = SystemBlueprintService;
exports.SystemBlueprintService = SystemBlueprintService = __decorate([
    (0, common_1.Injectable)()
], SystemBlueprintService);
//# sourceMappingURL=system-blueprint.service.js.map