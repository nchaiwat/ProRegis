export interface BlueprintSection {
    id: string;
    filename: string;
    title: string;
    content: string;
    line_count: number;
    has_mermaid: boolean;
    updated_at: string;
}
export declare class SystemBlueprintService {
    private resolveBlueprintDir;
    private extractTitle;
    getBlueprint(): {
        application: string;
        framework_version: string;
        last_updated_at: string | null;
        total_sections: number;
        sections: BlueprintSection[];
    };
    buildExportMarkdown(): {
        filename: string;
        content: string;
        totalSections: number;
    };
}
