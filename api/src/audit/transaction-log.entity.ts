import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, Index } from 'typeorm';

@Entity('transaction_logs')
export class TransactionLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Index('idx_trans_logs_category')
  @Column({ type: 'varchar', length: 50 })
  category: string; // 'ciam_sso', 'security_break_glass', 'system_setting'

  @Column({ type: 'varchar', length: 100 })
  action: string; // e.g., 'login_success', 'login_failed', 'toggle_break_glass'

  @Column({ type: 'varchar', length: 20, default: 'success' })
  status: string; // 'success', 'failed', 'warning', 'info'

  @Index('idx_trans_logs_ip')
  @Column({ name: 'ip_address', type: 'varchar', length: 50, nullable: false, default: '127.0.0.1 (SYSTEM)' })
  ipAddress: string;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  @Column({ type: 'text', nullable: true })
  details: string | null;

  @Column({ name: 'records_count', type: 'int', default: 0 })
  recordsCount: number;

  @Column({ name: 'duration_ms', type: 'int', default: 0 })
  durationMs: number;

  @Column({ name: 'triggered_by', type: 'varchar', length: 100 })
  triggeredBy: string;

  @Index('idx_trans_logs_event_id')
  @Column({ name: 'event_id', type: 'int', nullable: true })
  eventId: number | null;

  @Index('idx_trans_logs_severity')
  @Column({ type: 'varchar', length: 20, default: 'INFO' })
  severity: string;

  @Column({ name: 'actor_username', type: 'varchar', length: 100, nullable: true })
  actorUsername: string | null;

  @Column({ name: 'target_username', type: 'varchar', length: 100, nullable: true })
  targetUsername: string | null;

  @Index('idx_trans_logs_shipped')
  @Column({ name: 'shipped_to_ciam', type: 'boolean', default: false })
  shippedToCiam: boolean;

  @Column({ name: 'shipped_at', type: 'timestamptz', nullable: true })
  shippedAt: Date | null;

  @Index('idx_trans_logs_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
