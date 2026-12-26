import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { Product, ProductStatRecord } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VIEW_SESSION_STORAGE_KEY = 'rizeden_product_views_v1';
const VIEW_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes per browser session per product

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'object' && 'toDate' in (val as Record<string, unknown>)) {
    try {
      return (val as { toDate: () => Date }).toDate();
    } catch {
      return null;
    }
  }
  return null;
}

function readSessionViewMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(VIEW_SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

function writeSessionViewMap(map: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(VIEW_SESSION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function canRecordViewInSession(productId: string): boolean {
  const now = Date.now();
  const map = readSessionViewMap();
  const last = map[productId];
  if (typeof last === 'number' && now - last < VIEW_COOLDOWN_MS) {
    return false;
  }
  map[productId] = now;
  // Prune stale entries to keep sessionStorage tiny
  for (const [key, ts] of Object.entries(map)) {
    if (typeof ts !== 'number' || now - ts > VIEW_COOLDOWN_MS * 6) {
      delete map[key];
    }
  }
  writeSessionViewMap(map);
  return true;
}

function parseStatDoc(id: string, data: Record<string, unknown>): ProductStatRecord {
  return {
    productId: typeof data.productId === 'string' ? data.productId : id,
    viewCount: typeof data.viewCount === 'number' && Number.isFinite(data.viewCount) ? data.viewCount : 0,
    cartAddCount:
      typeof data.cartAddCount === 'number' && Number.isFinite(data.cartAddCount)
        ? data.cartAddCount
        : 0,
    lastViewedAt: toDate(data.lastViewedAt),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export async function fetchTopProductStats(
  maxCount = 24,
): Promise<Record<string, ProductStatRecord>> {
  try {
    const statsQuery = query(
      collection(db, 'productStats'),
      orderBy('viewCount', 'desc'),
      limit(maxCount),
    );
    const snap = await getDocs(statsQuery);
    const map: Record<string, ProductStatRecord> = {};
    snap.docs.forEach((docSnap) => {
      const parsed = parseStatDoc(docSnap.id, docSnap.data() as Record<string, unknown>);
      map[parsed.productId] = parsed;
    });
    return map;
  } catch (err) {
    console.warn('Ürün istatistikleri yüklenemedi:', err);
    return {};
  }
}

export async function fetchAllProductStats(
  maxCount = 300,
): Promise<Record<string, ProductStatRecord>> {
  try {
    const statsQuery = query(
      collection(db, 'productStats'),
      orderBy('viewCount', 'desc'),
      limit(maxCount),
    );
    const snap = await getDocs(statsQuery);
    const map: Record<string, ProductStatRecord> = {};
    snap.docs.forEach((docSnap) => {
      const parsed = parseStatDoc(docSnap.id, docSnap.data() as Record<string, unknown>);
      map[parsed.productId] = parsed;
    });
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'productStats');
  }
}

export async function recordProductView(product: Product): Promise<boolean> {
  if (!product.fromFirestore) return false;
  if (!VALID_ID_REGEX.test(product.id)) return false;
  if (!canRecordViewInSession(product.id)) return false;

  const ref = doc(db, 'productStats', product.id);
  try {
    await updateDoc(ref, {
      viewCount: increment(1),
      lastViewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          productId: product.id,
          viewCount: 1,
          cartAddCount: 0,
          lastViewedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (createErr) {
        console.warn('Ürün ziyaret kaydı oluşturulamadı:', createErr);
        return false;
      }
    }
    console.warn('Ürün ziyaret kaydı güncellenemedi:', err);
    return false;
  }
}

export async function recordProductCartAdd(product: Product): Promise<boolean> {
  if (!product.fromFirestore) return false;
  if (!VALID_ID_REGEX.test(product.id)) return false;

  const ref = doc(db, 'productStats', product.id);
  try {
    await updateDoc(ref, {
      cartAddCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          productId: product.id,
          viewCount: 0,
          cartAddCount: 1,
          lastViewedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (createErr) {
        console.warn('Sepete ekleme istatistiği oluşturulamadı:', createErr);
        return false;
      }
    }
    console.warn('Sepete ekleme istatistiği güncellenemedi:', err);
    return false;
  }
}

export async function resetSingleProductStat(productId: string): Promise<void> {
  if (!VALID_ID_REGEX.test(productId)) return;
  const ref = doc(db, 'productStats', productId);
  try {
    await updateDoc(ref, {
      viewCount: 0,
      cartAddCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `productStats/${productId}`);
  }
}

export async function resetAllProductStats(productIds: string[]): Promise<number> {
  const validIds = productIds.filter((id) => VALID_ID_REGEX.test(id));
  if (validIds.length === 0) return 0;

  try {
    let resetCount = 0;
    for (let i = 0; i < validIds.length; i += 400) {
      const chunk = validIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const productId of chunk) {
        batch.update(doc(db, 'productStats', productId), {
          viewCount: 0,
          cartAddCount: 0,
          updatedAt: serverTimestamp(),
        });
        resetCount += 1;
      }
      await batch.commit();
    }
    return resetCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'productStats');
  }
}
