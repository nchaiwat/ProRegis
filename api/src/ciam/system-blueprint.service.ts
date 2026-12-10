import { Injectable, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { CIAM_FRAMEWORK_VERSION } from './ciam.service';

export interface BlueprintSection {
  id: string;
  filename: string;
  title: string;
  content: string;
  line_count: number;
  has_mermaid: boolean;
  updated_at: string;
}

@Injectable()
export class SystemBlueprintService {
  private resolveBlueprintDir(): string {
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
      } catch {
        // try next candidate
      }
    }
    throw new NotFoundException('ไม่พบโฟลเดอร์เอกสาร System Blueprint (docs/blueprint)');
  }

  private extractTitle(filename: string, content: string): string {
    const firstHeading = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('# '));
    if (firstHeading) {
      return firstHeading.replace(/^#\s+/, '').trim();
    }
    return filename.replace(/\.md$/i, '');
  }

  getBlueprint(): {
    application: string;
    framework_version: string;
    last_updated_at: string | null;
    total_sections: number;
    sections: BlueprintSection[];
  } {
    const dir = this.resolveBlueprintDir();
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.md') && !f.includes('..') && !f.includes('/') && !f.includes('\\'))
      .sort();

    if (files.length === 0) {
      throw new NotFoundException('ไม่พบไฟล์เอกสาร .md ใน docs/blueprint');
    }

    let latestMtimeMs = 0;
    const sections: BlueprintSection[] = files.map((filename) => {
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
      framework_version: CIAM_FRAMEWORK_VERSION,
      last_updated_at: latestMtimeMs ? new Date(latestMtimeMs).toISOString() : null,
      total_sections: sections.length,
      sections,
    };
  }

  buildExportMarkdown(): { filename: string; content: string; totalSections: number } {
    const blueprint = this.getBlueprint();
    const now = new Date();
    const dateStamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate(),
    ).padStart(2, '0')}`;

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
}
