import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';
import { TransactionLog } from './transaction-log.entity';
import { resolveStandardEventMeta, redactSecretsInValue } from './event-taxonomy';

export type TransactionLogShipper = (log: TransactionLog) => Promise<void> | void;

let transactionLogShipper: TransactionLogShipper | null = null;

export function setTransactionLogShipper(fn: TransactionLogShipper | null) {
  transactionLogShipper = fn;
}

export function normalizeAuditIp(ip?: string | null): string {
  if (!ip || !String(ip).trim()) {
    return '127.0.0.1 (SYSTEM)';
  }
  const first = String(ip).split(',')[0].trim().replace(/^::ffff:/, '');
  if (!first) {
    return '127.0.0.1 (SYSTEM)';
  }
  return first.slice(0, 50);
}

export interface TransactionLogFilters {
  limit?: number;
  eventId?: number;
  category?: string;
  severity?: string;
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepository: Repository<AuditLog>,
    @InjectRepository(TransactionLog)
    private readonly transactionLogRepository: Repository<TransactionLog>,
  ) {}

  async logAction(
    actorUsername: string,
    action: string,
    resource: string,
    resourceId: string | null = null,
    ipAddress: string | null = null,
    userAgent: string | null = null,
    details: any = null,
  ): Promise<AuditLog> {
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

  async recordTransactionLog(params: {
    category: 'ciam_sso' | 'security_break_glass' | 'system_setting' | 'security_bot_defense' | 'auth' | 'identity' | 'spoke_app' | string;
    action: string;
    status?: 'success' | 'failed' | 'warning' | 'info' | string;
    ipAddress?: string | null;
    message: string;
    details?: any;
    recordsCount?: number;
    durationMs?: number;
    triggeredBy: string;
    eventId?: number;
    severity?: string;
    actorUsername?: string | null;
    targetUsername?: string | null;
  }): Promise<TransactionLog> {
    const redactedDetails =
      params.details !== undefined && params.details !== null
        ? typeof params.details === 'string'
          ? params.details
          : redactSecretsInValue(params.details)
        : null;

    const detailsObj =
      redactedDetails && typeof redactedDetails === 'object' ? redactedDetails : undefined;

    const detailsStr =
      redactedDetails !== null
        ? typeof redactedDetails === 'string'
          ? redactedDetails
          : JSON.stringify(redactedDetails)
        : null;

    const meta = resolveStandardEventMeta({
      category: params.category,
      action: params.action,
      status: params.status || 'success',
      details: detailsObj,
      eventId: params.eventId,
      severity: params.severity,
    });

    const derivedActor =
      (params.actorUsername && params.actorUsername.trim()) ||
      String(params.triggeredBy || 'system')
        .replace(/^(user|system|ip):/i, '')
        .trim() ||
      'system';

    const derivedTarget =
      (params.targetUsername && params.targetUsername.trim()) ||
      (detailsObj && ((detailsObj as any).username || (detailsObj as any).user)
        ? String((detailsObj as any).username || (detailsObj as any).user).trim()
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

    // Non-blocking best-effort shipping to Central IAM (never blocks caller flow)
    if (transactionLogShipper) {
      Promise.resolve()
        .then(() => transactionLogShipper!(saved))
        .catch(() => {});
    }

    return saved;
  }

  async getTransactionLogs(limit = 100): Promise<TransactionLog[]> {
    return this.transactionLogRepository.find({
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async queryTransactionLogs(filters: TransactionLogFilters = {}): Promise<TransactionLog[]> {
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
      qb.andWhere(
        '(LOWER(tx.message) LIKE :q OR LOWER(tx.action) LIKE :q OR LOWER(tx.triggeredBy) LIKE :q OR LOWER(COALESCE(tx.actorUsername, \'\')) LIKE :q OR LOWER(COALESCE(tx.targetUsername, \'\')) LIKE :q OR LOWER(COALESCE(tx.ipAddress, \'\')) LIKE :q)',
        { q },
      );
    }

    const take = Math.min(500, Math.max(1, filters.limit || 100));
    return qb.orderBy('tx.createdAt', 'DESC').take(take).getMany();
  }

  async getUnshippedTransactionLogs(since: Date, limit = 100): Promise<TransactionLog[]> {
    return this.transactionLogRepository
      .createQueryBuilder('tx')
      .where('tx.shippedToCiam = :shipped', { shipped: false })
      .andWhere('tx.createdAt >= :since', { since })
      .orderBy('tx.createdAt', 'ASC')
      .take(Math.min(100, Math.max(1, limit)))
      .getMany();
  }

  async markTransactionLogsShipped(ids: number[]): Promise<void> {
    if (!ids || ids.length === 0) return;
    await this.transactionLogRepository.update(
      { id: In(ids) },
      { shippedToCiam: true, shippedAt: new Date() },
    );
  }
}
