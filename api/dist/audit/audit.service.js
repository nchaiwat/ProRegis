"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditService = void 0;
exports.setTransactionLogShipper = setTransactionLogShipper;
exports.normalizeAuditIp = normalizeAuditIp;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const audit_log_entity_1 = require("./audit-log.entity");
const transaction_log_entity_1 = require("./transaction-log.entity");
const event_taxonomy_1 = require("./event-taxonomy");
let transactionLogShipper = null;
function setTransactionLogShipper(fn) {
    transactionLogShipper = fn;
}
function normalizeAuditIp(ip) {
    if (!ip || !String(ip).trim()) {
        return '127.0.0.1 (SYSTEM)';
    }
    const first = String(ip).split(',')[0].trim().replace(/^::ffff:/, '');
    if (!first) {
        return '127.0.0.1 (SYSTEM)';
    }
    return first.slice(0, 50);
}
let AuditService = class AuditService {
    auditRepository;
    transactionLogRepository;
    constructor(auditRepository, transactionLogRepository) {
        this.auditRepository = auditRepository;
        this.transactionLogRepository = transactionLogRepository;
    }
    async logAction(actorUsername, action, resource, resourceId = null, ipAddress = null, userAgent = null, details = null) {
        const detailsStr = details ? JSON.stringify(details) : null;
        const log = this.auditRepository.create({
            actorUsername,
            action,
            resource,
            resourceId,
            ipAddress,
            userAgent,
            details: detailsStr,
        });
        return this.auditRepository.save(log);
    }
    async recordTransactionLog(params) {
        const redactedDetails = params.details !== undefined && params.details !== null
            ? typeof params.details === 'string'
                ? params.details
                : (0, event_taxonomy_1.redactSecretsInValue)(params.details)
            : null;
        const detailsObj = redactedDetails && typeof redactedDetails === 'object' ? redactedDetails : undefined;
        const detailsStr = redactedDetails !== null
            ? typeof redactedDetails === 'string'
                ? redactedDetails
                : JSON.stringify(redactedDetails)
            : null;
        const meta = (0, event_taxonomy_1.resolveStandardEventMeta)({
            category: params.category,
            action: params.action,
            status: params.status || 'success',
            details: detailsObj,
            eventId: params.eventId,
            severity: params.severity,
        });
        const derivedActor = (params.actorUsername && params.actorUsername.trim()) ||
            String(params.triggeredBy || 'system')
                .replace(/^(user|system|ip):/i, '')
                .trim() ||
            'system';
        const derivedTarget = (params.targetUsername && params.targetUsername.trim()) ||
            (detailsObj && (detailsObj.username || detailsObj.user)
                ? String(detailsObj.username || detailsObj.user).trim()
                : null);
        const entry = this.transactionLogRepository.create({
            category: params.category,
            action: params.action,
            status: params.status || 'success',
            ipAddress: normalizeAuditIp(params.ipAddress),
            message: params.message.slice(0, 500),
            details: detailsStr,
            recordsCount: params.recordsCount ?? 0,
            durationMs: params.durationMs ?? 0,
            triggeredBy: params.triggeredBy.slice(0, 100),
            eventId: meta.eventId,
            severity: meta.severity,
            actorUsername: derivedActor.slice(0, 100),
            targetUsername: derivedTarget ? derivedTarget.slice(0, 100) : null,
            shippedToCiam: false,
            shippedAt: null,
        });
        const saved = await this.transactionLogRepository.save(entry);
        if (transactionLogShipper) {
            Promise.resolve()
                .then(() => transactionLogShipper(saved))
                .catch(() => { });
        }
        return saved;
    }
    async getTransactionLogs(limit = 100) {
        return this.transactionLogRepository.find({
            order: { createdAt: 'DESC' },
            take: limit,
        });
    }
    async queryTransactionLogs(filters = {}) {
        const qb = this.transactionLogRepository.createQueryBuilder('tx');
        if (filters.eventId !== undefined && Number.isFinite(filters.eventId)) {
            qb.andWhere('tx.eventId = :eventId', { eventId: filters.eventId });
        }
        if (filters.category && filters.category.trim()) {
            qb.andWhere('tx.category = :category', { category: filters.category.trim() });
        }
        if (filters.severity && filters.severity.trim()) {
            qb.andWhere('UPPER(tx.severity) = :severity', {
                severity: filters.severity.trim().toUpperCase(),
            });
        }
        if (filters.status && filters.status.trim()) {
            qb.andWhere('LOWER(tx.status) = :status', {
                status: filters.status.trim().toLowerCase(),
            });
        }
        if (filters.dateFrom && filters.dateFrom.trim()) {
            const from = new Date(filters.dateFrom);
            if (!isNaN(from.getTime())) {
                qb.andWhere('tx.createdAt >= :dateFrom', { dateFrom: from });
            }
        }
        if (filters.dateTo && filters.dateTo.trim()) {
            const to = new Date(filters.dateTo);
            if (!isNaN(to.getTime())) {
                if (/^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo.trim())) {
                    to.setHours(23, 59, 59, 999);
                }
                qb.andWhere('tx.createdAt <= :dateTo', { dateTo: to });
            }
        }
        if (filters.search && filters.search.trim()) {
            const q = `%${filters.search.trim().toLowerCase()}%`;
            qb.andWhere('(LOWER(tx.message) LIKE :q OR LOWER(tx.action) LIKE :q OR LOWER(tx.triggeredBy) LIKE :q OR LOWER(COALESCE(tx.actorUsername, \'\')) LIKE :q OR LOWER(COALESCE(tx.targetUsername, \'\')) LIKE :q OR LOWER(COALESCE(tx.ipAddress, \'\')) LIKE :q)', { q });
        }
        const take = Math.min(500, Math.max(1, filters.limit || 100));
        return qb.orderBy('tx.createdAt', 'DESC').take(take).getMany();
    }
    async getUnshippedTransactionLogs(since, limit = 100) {
        return this.transactionLogRepository
            .createQueryBuilder('tx')
            .where('tx.shippedToCiam = :shipped', { shipped: false })
            .andWhere('tx.createdAt >= :since', { since })
            .orderBy('tx.createdAt', 'ASC')
            .take(Math.min(100, Math.max(1, limit)))
            .getMany();
    }
    async markTransactionLogsShipped(ids) {
        if (!ids || ids.length === 0)
            return;
        await this.transactionLogRepository.update({ id: (0, typeorm_2.In)(ids) }, { shippedToCiam: true, shippedAt: new Date() });
    }
};
exports.AuditService = AuditService;
exports.AuditService = AuditService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(audit_log_entity_1.AuditLog)),
    __param(1, (0, typeorm_1.InjectRepository)(transaction_log_entity_1.TransactionLog)),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.Repository])
], AuditService);
//# sourceMappingURL=audit.service.js.map