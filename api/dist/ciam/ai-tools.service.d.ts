import { Repository } from 'typeorm';
import { Registration } from '../registration/registration.entity';
import { ProductionOrder } from '../production-order/production-order.entity';
import { ProductMetadata } from '../products/product-metadata.entity';
import { TransactionLog } from '../audit/transaction-log.entity';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
export declare const ALLOWED_READ_ONLY_TOOLS: readonly ["proregis_warranty_overview", "proregis_production_summary", "proregis_lookup_docnum", "proregis_user_security_summary", "proregis_image_catalog_summary"];
export declare const ALLOWED_CIAM_MCP_TOOLS: readonly ["ciam_get_dashboard_summary", "ciam_health_check", "ciam_list_users", "ciam_get_ghost_accounts", "ciam_get_spoke_data", "ciam_preview_offboarding_impact", "ciam_get_audit_logs", "ciam_get_portal_my_access"];
export declare function isMutationRequest(text: string): boolean;
export declare function assertReadOnlyToolAllowed(toolName: string, role: string): void;
export declare class AiToolsService {
    private readonly registrationRepo;
    private readonly productionOrderRepo;
    private readonly productMetadataRepo;
    private readonly transactionLogRepo;
    private readonly userRepo;
    private readonly usersService;
    private readonly logger;
    constructor(registrationRepo: Repository<Registration>, productionOrderRepo: Repository<ProductionOrder>, productMetadataRepo: Repository<ProductMetadata>, transactionLogRepo: Repository<TransactionLog>, userRepo: Repository<User>, usersService: UsersService);
    runWarrantyOverview(role: string): Promise<{
        total_registrations: number;
        active_warranties: number;
        last_7_days: number;
        last_30_days: number;
        optional_consent_rate_pct: number;
        top_provinces: {
            province: string;
            count: number;
        }[];
    }>;
    runProductionSummary(role: string): Promise<{
        total_production_orders: number;
        sampled_planned_qty: number;
        sampled_completed_qty: number;
        latest_orders: {
            doc_num: string;
            item_code: string;
            item_name: string | null;
            planned_qty: number;
            completed_qty: number;
            status: string | null;
        }[];
    }>;
    runLookupDocNum(docNum: string, role: string): Promise<{
        doc_num: string;
        found_in_production_orders: boolean;
        item_code: string | null;
        item_name: string | null;
        planned_qty: number | null;
        completed_qty: number | null;
        order_status: string | null;
        registered_units_count: number;
    }>;
    runUserSecuritySummary(role: string): Promise<{
        total_users: number;
        active_users: number;
        suspended_users: number;
        locked_users: number;
        ad_auth_users: number;
        local_auth_users: number;
        local_users_requiring_password_rotation: number;
        recent_7d_security_events: {
            [k: string]: number;
        };
    }>;
    runImageCatalogSummary(role: string): Promise<{
        total_custom_product_images: number;
        recent_items: {
            item_code: string;
            item_name: string | null;
        }[];
    }>;
    invokeCentralIamMcpTool(toolName: string, args: Record<string, any>, config: {
        ciamBaseUrl: string;
        m2mKey: string;
        role: string;
        allowMcp: boolean;
    }): Promise<{
        ok: boolean;
        data?: any;
        error?: string;
    }>;
    gatherScopedToolContext(userQuery: string, currentUser: {
        username?: string;
        role?: string;
    } | undefined, options: {
        allowMcp: boolean;
        ciamBaseUrl: string;
        ciamM2mKey: string;
        qrMode: string;
        ssoEnabled: boolean;
        breakGlassActive: boolean;
    }): Promise<{
        contextText: string;
        toolsUsed: string[];
        mutationBlocked: boolean;
        structured: Record<string, any>;
    }>;
}
