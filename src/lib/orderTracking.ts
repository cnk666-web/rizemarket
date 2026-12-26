import type { CartItem, RecentTrackingEntry } from '../types';

// Exact regex synchronized with firebase-blueprint.json & firestore.rules
export const TRACKING_CODE_REGEX = /^RZM-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const TRACKING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECENT_TRACKING_STORAGE_KEY = 'kackar_recent_tracking_v1';
const MAX_RECENT_CODES = 8;

function randomIndex(max: number): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

export function generateTrackingCode(): string {
  const part = () =>
    Array.from({ length: 4 }, () => TRACKING_ALPHABET[randomIndex(TRACKING_ALPHABET.length)]).join(
      '',
    );
  return `RZM-${part()}-${part()}`;
}

export function normalizeTrackingCode(raw: string): string {
  const stripped = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  if (stripped.startsWith('RZM') && stripped.length === 11) {
    return `RZM-${stripped.slice(3, 7)}-${stripped.slice(7, 11)}`;
  }

  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidTrackingCodeFormat(code: string): boolean {
  return TRACKING_CODE_REGEX.test(code);
}

export function maskRecipientName(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Misafir';
  if (parts.length === 1) {
    return parts[0].slice(0, 60);
  }
  const first = parts[0];
  const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
  const masked = `${first} ${lastInitial}.`;
  return masked.length >= 2 ? masked.slice(0, 60) : 'Misafir';
}

export function buildItemsSummary(items: CartItem[]): string[] {
  return items.slice(0, 20).map((item) => {
    const variantPart = item.variant ? ` (${item.variant})` : '';
    const line = `${item.quantity}× ${item.title}${variantPart}`;
    return line.slice(0, 160);
  });
}

export function loadRecentTrackingCodes(): RecentTrackingEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_TRACKING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is RecentTrackingEntry =>
          entry &&
          typeof entry.trackingCode === 'string' &&
          TRACKING_CODE_REGEX.test(entry.trackingCode) &&
          typeof entry.orderNumber === 'string',
      )
      .slice(0, MAX_RECENT_CODES);
  } catch {
    return [];
  }
}

export function saveRecentTrackingCode(entry: RecentTrackingEntry): void {
  try {
    const existing = loadRecentTrackingCodes().filter(
      (item) => item.trackingCode !== entry.trackingCode,
    );
    const next = [entry, ...existing].slice(0, MAX_RECENT_CODES);
    localStorage.setItem(RECENT_TRACKING_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}
