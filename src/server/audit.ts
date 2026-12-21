import { db } from '../db/index.ts';
import { auditLogs, notifications } from '../db/schema.ts';
import type { AppUserContext } from '../middleware/auth.ts';

export async function writeAuditLog(params: {
  actor?: AppUserContext;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actor?.userId ?? null,
      actorEmail: params.actor?.email ?? params.actorEmail ?? 'system',
      actorRole: params.actor?.primaryRole ?? params.actorRole ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      previousValue: params.previousValue ?? null,
      newValue: params.newValue ?? null,
      reason: params.reason ?? '',
    });
  } catch (error) {
    console.error('Failed to write audit log:', error);
  }
}

export async function createNotification(params: {
  recipientType: 'employee' | 'admin' | 'supervisor' | 'restaurant';
  recipientRef: string;
  orderId?: string | null;
  eventType: string;
  title: string;
  message: string;
}) {
  try {
    await db.insert(notifications).values({
      recipientType: params.recipientType,
      recipientRef: params.recipientRef,
      orderId: params.orderId ?? null,
      eventType: params.eventType,
      title: params.title,
      message: params.message,
      isRead: false,
    });
  } catch (error) {
    console.error('Failed to create notification:', error);
  }
}
