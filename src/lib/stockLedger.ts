import type { User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { db } from './firebase';
import { sanitizeSlugId } from './validation';
import type { StockMovementReason } from '../types';

export interface StockMovementInput {
  productId: string;
  sku: string;
  productTitle: string;
  previousStock: number;
  nextStock: number;
  reason: StockMovementReason;
  referenceCode?: string;
}

export function buildStockMovementPayload(user: User, input: StockMovementInput) {
  const prev = Math.max(0, Math.round(input.previousStock));
  const next = Math.max(0, Math.round(input.nextStock));
  const delta = next - prev;
  return {
    productId: input.productId.slice(0, 128),
    sku: (input.sku || 'SKU').slice(0, 40),
    productTitle: (input.productTitle || 'Ürün').slice(0, 120),
    delta,
    previousStock: prev,
    nextStock: next,
    reason: input.reason,
    ...(input.referenceCode ? { referenceCode: input.referenceCode.trim().slice(0, 60) } : {}),
    actorUid: user.uid,
    actorEmail: (user.email || 'admin').slice(0, 160),
    createdAt: serverTimestamp(),
  };
}

export function queueStockMovementInBatch(
  batch: WriteBatch,
  user: User | null,
  input: StockMovementInput,
  indexSuffix = 0,
): void {
  if (!user) return;
  const id = sanitizeSlugId(
    `stk-${Date.now()}-${indexSuffix}-${Math.random().toString(36).slice(2, 6)}`,
    'stk',
  );
  batch.set(doc(db, 'stockMovements', id), buildStockMovementPayload(user, input));
}

export async function logStockMovement(
  user: User | null,
  input: StockMovementInput,
): Promise<void> {
  if (!user) return;
  try {
    const id = sanitizeSlugId(`stk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, 'stk');
    await setDoc(doc(db, 'stockMovements', id), buildStockMovementPayload(user, input));
  } catch {
    // Non-blocking audit ledger write
  }
}
