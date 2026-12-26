import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface AdminAuditPayload {
  action: string;
  targetType: string;
  targetId?: string;
  summary: string;
}

export async function logAdminAction(
  user: User | null | undefined,
  payload: AdminAuditPayload,
): Promise<void> {
  if (!user || !user.uid || !user.email) return;
  try {
    await addDoc(collection(db, 'adminAuditLogs'), {
      actorUid: user.uid,
      actorEmail: user.email.slice(0, 160),
      action: payload.action.trim().slice(0, 80),
      targetType: payload.targetType.trim().slice(0, 40),
      targetId: (payload.targetId ?? '').trim().slice(0, 128),
      summary: payload.summary.trim().slice(0, 320),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log write
  }
}
