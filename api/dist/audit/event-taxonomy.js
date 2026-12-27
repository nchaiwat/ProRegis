"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactSecretsInString = redactSecretsInString;
exports.redactSecretsInValue = redactSecretsInValue;
exports.resolveStandardEventMeta = resolveStandardEventMeta;
exports.buildCiamIngestEvent = buildCiamIngestEvent;
exports.formatTransactionLogsExport = formatTransactionLogsExport;
const SECRET_KEY_PATTERN = /password|secret|token|api[_-]?key|authorization|cookie|pin[_-]?code|pin[_-]?hash|private[_-]?key/i;
function redactSecretsInString(value) {
    return value
        .replace(/sec_[A-Za-z0-9_]{6,}/g, '***REDACTED***')
        .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '***REDACTED***')
        .replace(/sk-[A-Za-z0-9\-_]{16,}/g, '***REDACTED***');
}
function redactSecretsInValue(value) {
    if (value === null || value === undefined)
        return value;
    if (typeof value === 'string')
        return redactSecretsInString(value);
    if (typeof value !== 'object')
        return value;
    if (Array.isArray(value)) {
        return value.map((item) => redactSecretsInValue(item));
    }
    const result = {};
    for (const [k, v] of Object.entries(value)) {
        if (SECRET_KEY_PATTERN.test(k)) {
            result[k] = '***REDACTED***';
        }
        else {
            result[k] = redactSecretsInValue(v);
        }
    }
    return result;
}
function normalizeSeverity(raw) {
    if (!raw)
        return null;
    const upper = raw.trim().toUpperCase();
    if (upper === 'INFO' ||
        upper === 'LOW' ||
        upper === 'MEDIUM' ||
        upper === 'HIGH' ||
        upper === 'CRITICAL') {
        return upper;
    }
    return null;
}
function resolveStandardEventMeta(params) {
    const category = (params.category || 'spoke_app').trim().toLowerCase();
    const action = (params.action || 'spoke_event').trim().toLowerCase();
    const eventCode = params.details && typeof params.details === 'object'
        ? String(params.details.event_code || '').trim().toUpperCase()
        : '';
    const explicitEventId = typeof params.eventId === 'number' && Number.isFinite(params.eventId)
        ? params.eventId
        : null;
    const explicitSeverity = normalizeSeverity(params.severity);
    let eventId = 5603;
    let standardCategory = 'SPOKE_APP';
    let severity = 'INFO';
    let actionType = `SPOKE_${action.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}`;
    if (eventCode === 'SSO-04') {
        eventId = 4625;
        standardCategory = 'AUTH';
        severity = 'MEDIUM';
        actionType = 'SPOKE_SSO_LOGIN_DENIED_INACTIVE';
    }
    else if (eventCode === 'SSO-01' || (category === 'ciam_sso' && action === 'login_success')) {
        eventId = 4648;
        standardCategory = 'AUTH';
        severity = 'INFO';
        actionType = 'SPOKE_SSO_LOGIN_SUCCESS';
    }
    else if (eventCode === 'SSO-02' || action === 'login_failed') {
        eventId = 4625;
        standardCategory = 'AUTH';
        severity = 'MEDIUM';
        actionType = category === 'ciam_sso' ? 'SPOKE_SSO_LOGIN_FAILED' : 'SPOKE_LOGIN_FAILED';
    }
    else if (eventCode === 'BG-01' || action === 'toggle_break_glass') {
        eventId = 5601;
        standardCategory = 'SPOKE_APP';
        severity = 'CRITICAL';
        actionType = 'SPOKE_BREAK_GLASS_TOGGLE';
    }
    else if (eventCode === 'BG-02' || action === 'fallback_ad_login' || action === 'local_login_success' || action === 'ad_login_success') {
        eventId = 4624;
        standardCategory = 'AUTH';
        severity = 'INFO';
        actionType =
            action === 'fallback_ad_login' ? 'SPOKE_BREAK_GLASS_LOGIN_SUCCESS' : 'SPOKE_LOGIN_SUCCESS';
    }
    else if (action === 'manual_logout') {
        eventId = 4634;
        standardCategory = 'AUTH';
        severity = 'INFO';
        actionType = 'SPOKE_LOGOFF';
    }
    else if (eventCode === 'TO-01' || action === 'session_idle_timeout') {
        eventId = 4647;
        standardCategory = 'AUTH';
        severity = 'LOW';
        actionType = 'SPOKE_IDLE_TIMEOUT';
    }
    else if (category === 'security_bot_defense' ||
        action === 'account_locked' ||
        action === 'ip_rate_limited' ||
        action === 'bot_honeypot_detected' ||
        action === 'bot_timing_violation') {
        eventId = 4740;
        standardCategory = 'AUTH';
        severity = 'HIGH';
        actionType = `SPOKE_${action.toUpperCase()}`;
    }
    else if (eventCode === 'CFG-01' ||
        category === 'system_setting' ||
        action === 'update_ciam_settings' ||
        action === 'update_ai_settings' ||
        action === 'update_system_setting' ||
        action === 'update_role_permissions') {
        eventId = 4719;
        standardCategory = 'POLICY';
        severity = 'MEDIUM';
        actionType = `SPOKE_${action.toUpperCase()}`;
    }
    else if (eventCode === 'SSO-03' || action === 'auto_provision_user' || action === 'user_created') {
        eventId = 4720;
        standardCategory = 'IDENTITY';
        severity = 'LOW';
        actionType = action === 'auto_provision_user' ? 'SPOKE_USER_AUTO_PROVISIONED' : 'SPOKE_USER_CREATED';
    }
    else if (action === 'account_reactivated' || action === 'user_enabled') {
        eventId = 4722;
        standardCategory = 'IDENTITY';
        severity = 'LOW';
        actionType = 'SPOKE_USER_ENABLED';
    }
    else if (action === 'local_password_rotated') {
        eventId = 4723;
        standardCategory = 'IDENTITY';
        severity = 'LOW';
        actionType = 'SPOKE_PASSWORD_CHANGED';
    }
    else if (action === 'admin_password_reset') {
        eventId = 4724;
        standardCategory = 'IDENTITY';
        severity = 'MEDIUM';
        actionType = 'SPOKE_PASSWORD_RESET_BY_ADMIN';
    }
    else if (action === 'account_deactivated' || action === 'user_disabled') {
        eventId = 4725;
        standardCategory = 'IDENTITY';
        severity = 'HIGH';
        actionType = 'SPOKE_USER_DISABLED';
    }
    else if (action === 'user_deleted') {
        eventId = 4726;
        standardCategory = 'IDENTITY';
        severity = 'HIGH';
        actionType = 'SPOKE_USER_DELETED';
    }
    else if (action === 'user_role_changed') {
        eventId = 4728;
        standardCategory = 'IDENTITY';
        severity = 'HIGH';
        actionType = 'SPOKE_USER_ROLE_CHANGED';
    }
    else if (action === 'user_updated' || action === 'user_pin_updated') {
        eventId = 4738;
        standardCategory = 'IDENTITY';
        severity = 'LOW';
        actionType = `SPOKE_${action.toUpperCase()}`;
    }
    else if (eventCode === 'BP-01' ||
        eventCode === 'BP-02' ||
        category === 'system_blueprint' ||
        action === 'view_system_blueprint' ||
        action === 'export_system_blueprint') {
        eventId = 5105;
        standardCategory = 'POLICY';
        severity = 'INFO';
        actionType = `SPOKE_${action.toUpperCase()}`;
    }
    else if (action === 'ciam_directory_sync') {
        eventId = 5301;
        standardCategory = 'SYNC';
        severity = 'INFO';
        actionType = 'SPOKE_DIRECTORY_SYNC';
    }
    else if (action === 'export_crm_csv' ||
        action === 'export_qr_csv' ||
        action === 'export_audit_logs') {
        eventId = 5602;
        standardCategory = 'SPOKE_APP';
        severity = 'LOW';
        actionType = `SPOKE_${action.toUpperCase()}`;
    }
    else if (action === 'clear_test_data' || action === 'delete_customer') {
        eventId = 5603;
        standardCategory = 'SPOKE_APP';
        severity = 'HIGH';
        actionType = `SPOKE_${action.toUpperCase()}`;
    }
    return {
        eventId: explicitEventId ?? eventId,
        standardCategory,
        actionType,
        severity: explicitSeverity ?? severity,
    };
}
function mapIngestStatus(status) {
    const lower = (status || 'info').trim().toLowerCase();
    if (lower === 'success')
        return 'SUCCESS';
    if (lower === 'failed' || lower === 'error')
        return 'FAILED';
    if (lower === 'warning' || lower === 'warn')
        return 'WARNING';
    return 'INFO';
}
function parseDetailsObject(details) {
    if (!details)
        return null;
    try {
        const parsed = JSON.parse(details);
        if (parsed && typeof parsed === 'object') {
            return redactSecretsInValue(parsed);
        }
        return { raw: redactSecretsInString(String(parsed)) };
    }
    catch {
        return { raw: redactSecretsInString(details) };
    }
}
function buildCiamIngestEvent(log) {
    const parsedDetails = parseDetailsObject(log.details);
    const meta = resolveStandardEventMeta({
        category: log.category,
        action: log.action,
        status: log.status,
        details: parsedDetails,
        eventId: log.eventId ?? undefined,
        severity: log.severity,
    });
    const actor = (log.actorUsername && log.actorUsername.trim()) ||
        (log.triggeredBy || 'system').replace(/^(user|system|ip):/i, '').trim() ||
        'system';
    const target = (log.targetUsername && log.targetUsername.trim()) ||
        (parsedDetails && (parsedDetails.username || parsedDetails.user)
            ? String(parsedDetails.username || parsedDetails.user)
            : null);
    return {
        event_id: meta.eventId,
        action_type: meta.actionType,
        severity: meta.severity,
        actor_username: actor,
        target_username: target,
        status: mapIngestStatus(log.status),
        reason: redactSecretsInString(log.message || log.action),
        ip_address: log.ipAddress || '127.0.0.1 (SYSTEM)',
        external_event_id: `proregis-tx-${log.id}`,
        occurred_at: (log.createdAt instanceof Date ? log.createdAt : new Date(log.createdAt)).toISOString(),
        details: parsedDetails,
    };
}
function escapeCsvCell(val) {
    const str = val === null || val === undefined ? '' : String(val);
    return `"${str.replace(/"/g, '""')}"`;
}
function escapeCefValue(val) {
    if (val === null || val === undefined)
        return '';
    return String(val)
        .replace(/\\/g, '\\\\')
        .replace(/=/g, '\\=')
        .replace(/\r?\n/g, ' ');
}
function mapCefSeverity(severity) {
    switch ((severity || 'INFO').toUpperCase()) {
        case 'CRITICAL':
            return 10;
        case 'HIGH':
            return 8;
        case 'MEDIUM':
            return 5;
        case 'LOW':
            return 3;
        default:
            return 1;
    }
}
function formatTransactionLogsExport(logs, format) {
    if (format === 'json') {
        const ecsRecords = logs.map((log) => {
            const evt = buildCiamIngestEvent(log);
            return {
                '@timestamp': evt.occurred_at,
                ecs: { version: '8.11.0' },
                service: { name: 'proregis', version: '2.20.0' },
                event: {
                    code: String(evt.event_id),
                    action: evt.action_type,
                    category: [log.category],
                    outcome: evt.status === 'SUCCESS' ? 'success' : evt.status === 'FAILED' ? 'failure' : 'unknown',
                },
                log: { level: evt.severity.toLowerCase() },
                source: { ip: evt.ip_address },
                user: {
                    name: evt.actor_username,
                    ...(evt.target_username ? { target: { name: evt.target_username } } : {}),
                },
                message: evt.reason,
                proregis: {
                    external_event_id: evt.external_event_id,
                    shipped_to_ciam: Boolean(log.shippedToCiam),
                    shipped_at: log.shippedAt ? new Date(log.shippedAt).toISOString() : null,
                    details: evt.details,
                },
            };
        });
        return {
            content: JSON.stringify(ecsRecords, null, 2),
            contentType: 'application/json; charset=utf-8',
            extension: 'json',
        };
    }
    if (format === 'cef') {
        const lines = logs.map((log) => {
            const evt = buildCiamIngestEvent(log);
            const sevNum = mapCefSeverity(evt.severity);
            const extParts = [
                `src=${escapeCefValue(evt.ip_address)}`,
                `suser=${escapeCefValue(evt.actor_username)}`,
                evt.target_username ? `duser=${escapeCefValue(evt.target_username)}` : '',
                `outcome=${escapeCefValue(evt.status)}`,
                `msg=${escapeCefValue(evt.reason)}`,
                `externalId=${escapeCefValue(evt.external_event_id)}`,
            ].filter(Boolean);
            return `CEF:0|WindowAsia|ProRegis|2.20.0|${evt.event_id}|${escapeCefValue(evt.action_type)}|${sevNum}|${extParts.join(' ')}`;
        });
        return {
            content: lines.join('\n'),
            contentType: 'text/plain; charset=utf-8',
            extension: 'cef',
        };
    }
    const BOM = '\uFEFF';
    const header = 'id,occurred_at,event_id,severity,category,action,status,actor_username,target_username,ip_address,shipped_to_ciam,message';
    const rows = logs.map((log) => {
        const evt = buildCiamIngestEvent(log);
        return [
            log.id,
            escapeCsvCell(evt.occurred_at),
            evt.event_id,
            escapeCsvCell(evt.severity),
            escapeCsvCell(log.category),
            escapeCsvCell(log.action),
            escapeCsvCell(evt.status),
            escapeCsvCell(evt.actor_username),
            escapeCsvCell(evt.target_username || ''),
            escapeCsvCell(evt.ip_address),
            log.shippedToCiam ? 'true' : 'false',
            escapeCsvCell(evt.reason),
        ].join(',');
    });
    return {
        content: BOM + [header, ...rows].join('\r\n'),
        contentType: 'text/csv; charset=utf-8',
        extension: 'csv',
    };
}
//# sourceMappingURL=event-taxonomy.js.map