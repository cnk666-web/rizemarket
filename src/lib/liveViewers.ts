import { useEffect, useState } from 'react';

export type TrafficPeriod = 'night' | 'day' | 'peak';
export type TrafficArchetype = 'silent' | 'quiet' | 'steady' | 'lively' | 'hot';

export interface LiveViewerProductHint {
  id: string;
  badge?: string;
  category?: string;
  price?: number;
  compareAtPrice?: number;
}

export interface LiveViewerSnapshot {
  count: number;
  prevCount: number;
  period: TrafficPeriod;
  archetype: TrafficArchetype;
  delta: number;
}

interface TimeContext {
  hour: number;
  minute: number;
  fractionalHour: number;
  isWeekend: boolean;
  period: TrafficPeriod;
}

interface ViewerProfile {
  period: TrafficPeriod;
  archetype: TrafficArchetype;
  min: number;
  max: number;
  target: number;
  /** Average milliseconds between viewer updates for this product right now. */
  avgIntervalMs: number;
}

interface ViewerEntry {
  hint: LiveViewerProductHint;
  count: number;
  prevCount: number;
  delta: number;
  period: TrafficPeriod;
  archetype: TrafficArchetype;
  priorityCount: number;
  /** Short-lived traffic wave momentum (-1..+1) so numbers ebb & surge naturally instead of ping-ponging. */
  momentum: number;
  momentumTicksLeft: number;
  nextUpdateAt: number;
  listeners: Set<(snapshot: LiveViewerSnapshot) => void>;
}

const activeEntries = new Map<string, ViewerEntry>();
const recentSnapshots = new Map<string, { count: number; updatedAt: number }>();
const mostViewedRankMap = new Map<string, number>();
let lastRegisteredRankKey = '';
let schedulerTimer: number | null = null;
let visibilityListenerAttached = false;
let lastHiddenAt = 0;

/**
 * Avalanche-mixed 32-bit hash (FNV-1a + Murmur3 finalizer) so even sequential IDs
 * like "prod-1", "prod-2", "prod-3" spread uniformly with zero clustering.
 */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Resolves current Turkey (Europe/Istanbul) local time so shopping-hour traffic
 * reflects Turkish shopper rhythms regardless of browser timezone.
 */
export function getIstanbulTimeContext(now: Date = new Date()): TimeContext {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? now.getHours());
    const rawMinute = Number(parts.find((p) => p.type === 'minute')?.value ?? now.getMinutes());
    const weekday = (parts.find((p) => p.type === 'weekday')?.value ?? '').toLowerCase();

    const hour = Number.isFinite(rawHour) ? rawHour % 24 : now.getHours();
    const minute = Number.isFinite(rawMinute) ? Math.max(0, Math.min(59, rawMinute)) : now.getMinutes();
    const isWeekend = weekday.startsWith('sat') || weekday.startsWith('sun');
    const period: TrafficPeriod = hour < 10 ? 'night' : hour < 18 ? 'day' : 'peak';

    return {
      hour,
      minute,
      fractionalHour: hour + minute / 60,
      isWeekend,
      period,
    };
  } catch {
    const hour = now.getHours();
    const minute = now.getMinutes();
    const day = now.getDay();
    const period: TrafficPeriod = hour < 10 ? 'night' : hour < 18 ? 'day' : 'peak';
    return {
      hour,
      minute,
      fractionalHour: hour + minute / 60,
      isWeekend: day === 0 || day === 6,
      period,
    };
  }
}

/**
 * Assigns each product a realistic power-law traffic archetype with a slowly rotating
 * 25-minute demand wave so the storefront naturally mixes 0–1 quiet items, mid-tier
 * items (4–12), lively items (13–20), and trending items (20–30+) — never uniform!
 */
function resolveProductArchetype(
  hint: LiveViewerProductHint,
  explicitRank?: number,
): {
  archetype: TrafficArchetype;
  baseHash: number;
  waveHash: number;
} {
  const baseHash = hashString(hint.id);
  // Rotate gentle demand waves every ~25 minutes so hot & quiet items evolve over the day
  const waveBucket = Math.floor(Date.now() / (1000 * 60 * 25));
  const waveHash = hashString(`${hint.id}:wave:${waveBucket}`);

  // Primary uniform roll 0..0.999
  const baseRoll = (baseHash % 1000) / 1000;
  // Secondary wave nudge -0.14..+0.14
  const waveShift = (((waveHash % 281) - 140) / 1000);

  // Subtle nudges from real merchandising cues (kept restrained so categories still vary widely)
  let cueBoost = 0;
  const badgeText = (hint.badge ?? '').toLocaleLowerCase('tr-TR');
  if (
    badgeText.includes('çok satan') ||
    badgeText.includes('yeni hasat') ||
    badgeText.includes('fırsat')
  ) {
    cueBoost += 0.11;
  } else if (badgeText.length > 0) {
    cueBoost += 0.04;
  }
  if (hint.compareAtPrice && hint.price && hint.compareAtPrice > hint.price) {
    cueBoost += 0.06;
  }

  // Rare rotating viral/campaign spike (~5% chance in any 25-min window)
  const viralRoll = ((waveHash >>> 12) % 1000) / 1000;
  if (viralRoll > 0.955) {
    return { archetype: 'hot', baseHash, waveHash };
  }

  const score = Math.max(0, Math.min(0.999, baseRoll + waveShift + cueBoost));

  // True e-commerce long-tail distribution:
  // ~23% silent (0-2), ~24% quiet (1-6), ~23% steady (5-13), ~17% lively (12-21), ~13% hot (19-30+)
  let archetype: TrafficArchetype;
  if (score < 0.23) {
    archetype = 'silent';
  } else if (score < 0.47) {
    archetype = 'quiet';
  } else if (score < 0.70) {
    archetype = 'steady';
  } else if (score < 0.87) {
    archetype = 'lively';
  } else {
    archetype = 'hot';
  }

  // Keep products currently featured in "En Çok İncelenenler" coherent with their storefront rank
  const mostViewedRank = explicitRank ?? mostViewedRankMap.get(hint.id);
  if (mostViewedRank !== undefined) {
    const rankOrder: Record<TrafficArchetype, number> = {
      silent: 0,
      quiet: 1,
      steady: 2,
      lively: 3,
      hot: 4,
    };
    const minArchetype: TrafficArchetype =
      mostViewedRank <= 3 ? 'hot' : mostViewedRank <= 6 ? 'lively' : 'steady';
    if (rankOrder[archetype] < rankOrder[minArchetype]) {
      archetype = minArchetype;
    }
  }

  return { archetype, baseHash, waveHash };
}

/**
 * Builds the product's current [min, max, target] viewer profile based on Istanbul time
 * and its distinct traffic archetype so numbers across the storefront span 0 to 30+ organically.
 */
function computeViewerProfile(
  hint: LiveViewerProductHint,
  ctx: TimeContext,
  explicitRank?: number,
): ViewerProfile {
  const { archetype, baseHash, waveHash } = resolveProductArchetype(hint, explicitRank);
  const h = ctx.fractionalHour;
  const weekendFactor = ctx.isWeekend ? 1.08 : 1.0;
  // Individual per-product spread inside its archetype band (-0.5..+0.5)
  const individualBias = ((((baseHash >>> 10) ^ (waveHash >>> 6)) % 101) - 50) / 100;

  // 1. NIGHT WINDOW: 00:00 – 09:59
  // Almost everything is genuinely quiet (0-1); only rare hot items touch 2-3 near midnight or 09:00
  if (ctx.period === 'night') {
    const isShoulder = h < 1.5 || h >= 8.25;
    if (archetype === 'silent' || archetype === 'quiet') {
      return {
        period: 'night',
        archetype,
        min: 0,
        max: 1,
        target: isShoulder ? 0.35 : 0.14,
        avgIntervalMs: 7200,
      };
    }
    if (archetype === 'steady') {
      return {
        period: 'night',
        archetype,
        min: 0,
        max: isShoulder ? 2 : 1,
        target: isShoulder ? 0.8 : 0.32,
        avgIntervalMs: 6200,
      };
    }
    if (archetype === 'lively') {
      return {
        period: 'night',
        archetype,
        min: 0,
        max: isShoulder ? 3 : 2,
        target: isShoulder ? 1.4 : 0.65,
        avgIntervalMs: 5200,
      };
    }
    // hot at night
    return {
      period: 'night',
      archetype,
      min: 0,
      max: isShoulder ? 4 : 2,
      target: isShoulder ? 2.1 : 1.0,
      avgIntervalMs: 4600,
    };
  }

  // 2. DAYTIME WINDOW: 10:00 – 17:59
  // Wide realistic contrast: silent products stay 0–2, quiet 1–5, steady 5–13, lively 13–21, hot 19–28
  if (ctx.period === 'day') {
    const dayProgress = Math.max(0, Math.min(1, (h - 10) / 8));
    const lunchWave = Math.exp(-Math.pow(h - 13.15, 2) / 2.0) * 1.4;
    const waveLift = dayProgress * 1.6 + lunchWave;

    switch (archetype) {
      case 'silent':
        return {
          period: 'day',
          archetype,
          min: 0,
          max: 2,
          target: Math.max(0, Math.min(1.6, 0.55 + individualBias * 0.7)),
          avgIntervalMs: 4800,
        };
      case 'quiet':
        return {
          period: 'day',
          archetype,
          min: 1,
          max: 6,
          target: Math.max(1, Math.min(5.5, (2.6 + waveLift * 0.35 + individualBias * 1.6) * weekendFactor)),
          avgIntervalMs: 3600,
        };
      case 'steady':
        return {
          period: 'day',
          archetype,
          min: 4,
          max: 14,
          target: Math.max(4, Math.min(13, (7.4 + waveLift * 0.75 + individualBias * 3.2) * weekendFactor)),
          avgIntervalMs: 2900,
        };
      case 'lively':
        return {
          period: 'day',
          archetype,
          min: 11,
          max: 22,
          target: Math.max(11, Math.min(21, (15.0 + waveLift * 0.95 + individualBias * 3.8) * weekendFactor)),
          avgIntervalMs: 2300,
        };
      case 'hot':
        return {
          period: 'day',
          archetype,
          min: 18,
          max: 29,
          target: Math.max(18, Math.min(28, (22.2 + waveLift * 1.15 + individualBias * 4.2) * weekendFactor)),
          avgIntervalMs: 1950,
        };
    }
  }

  // 3. EVENING PEAK WINDOW: 18:00 – 23:59
  // Prime time 20:00–22:30 surge; quiet products STILL stay low (0–3) while stars surge to 22–34
  const primeWave = Math.exp(-Math.pow(h - 21.15, 2) / 4.2) * 2.6;
  const lateWindDown = h >= 22.6 ? ((h - 22.6) / 1.4) * 2.2 : 0;
  const eveningLift = primeWave - lateWindDown;

  switch (archetype) {
    case 'silent':
      return {
        period: 'peak',
        archetype,
        min: 0,
        max: 3,
        target: Math.max(0, Math.min(2.2, 0.85 + individualBias * 0.9)),
        avgIntervalMs: 4400,
      };
    case 'quiet':
      return {
        period: 'peak',
        archetype,
        min: 1,
        max: 7,
        target: Math.max(1, Math.min(6.5, (3.2 + eveningLift * 0.35 + individualBias * 2.0) * weekendFactor)),
        avgIntervalMs: 3200,
      };
    case 'steady':
      return {
        period: 'peak',
        archetype,
        min: 6,
        max: 16,
        target: Math.max(6, Math.min(15, (9.6 + eveningLift * 0.75 + individualBias * 3.6) * weekendFactor)),
        avgIntervalMs: 2500,
      };
    case 'lively':
      return {
        period: 'peak',
        archetype,
        min: 14,
        max: 25,
        target: Math.max(14, Math.min(24, (18.0 + eveningLift * 0.95 + individualBias * 4.0) * weekendFactor)),
        avgIntervalMs: 2050,
      };
    case 'hot':
      return {
        period: 'peak',
        archetype,
        min: 21,
        max: 34,
        target: Math.max(21, Math.min(32, (25.6 + eveningLift * 1.2 + individualBias * 4.5) * weekendFactor)),
        avgIntervalMs: 1750,
      };
  }
}

/**
 * Picks a diverse initial count inside [min, max] and avoids duplicating exact numbers
 * already crowded on currently visible products.
 */
function computeInitialCount(hint: LiveViewerProductHint, profile: ViewerProfile): number {
  const hash = hashString(`${hint.id}:init:${Math.floor(Date.now() / (1000 * 60 * 6))}`);

  let candidate: number;
  if (profile.max <= 1) {
    const roll = (hash % 1000) / 1000;
    candidate = roll < profile.target ? 1 : 0;
  } else {
    const span = profile.max - profile.min;
    // Spread naturally around target across a wide slice of the archetype's band
    const spreadRadius = Math.max(1, Math.round(span * 0.42));
    const offset = ((hash >>> 4) % (spreadRadius * 2 + 1)) - spreadRadius;
    candidate = Math.max(profile.min, Math.min(profile.max, Math.round(profile.target) + offset));
  }

  // Anti-cloning check across currently visible products (for counts >= 2 where variety is most noticeable)
  if (profile.max - profile.min >= 3 && activeEntries.size >= 2) {
    const countsInUse = new Map<number, number>();
    for (const entry of activeEntries.values()) {
      countsInUse.set(entry.count, (countsInUse.get(entry.count) ?? 0) + 1);
    }

    if ((countsInUse.get(candidate) ?? 0) >= 1) {
      let best = candidate;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let v = profile.min; v <= profile.max; v += 1) {
        const dupPenalty = (countsInUse.get(v) ?? 0) * 6;
        const distPenalty = Math.abs(v - profile.target) * 0.45;
        const tieBreaker = (hashString(`${hint.id}:${v}`) % 100) / 1000;
        const totalScore = dupPenalty + distPenalty + tieBreaker;
        if (totalScore < bestScore) {
          bestScore = totalScore;
          best = v;
        }
      }
      candidate = best;
    }
  }

  return candidate;
}

/**
 * Computes how many milliseconds until this specific product should next fluctuate.
 * Priority (product detail page) updates faster; grid cards stagger asynchronously.
 */
function rollNextIntervalMs(profile: ViewerProfile, isPriority: boolean): number {
  const priorityScale = isPriority ? 0.72 : 1.12;
  const base = profile.avgIntervalMs * priorityScale;
  // Wide jitter (0.55x to 1.55x) so products NEVER tick in lockstep
  const jitter = 0.55 + Math.random() * 1.0;
  const minMs = isPriority ? 1400 : 1900;
  const maxMs = profile.period === 'night' ? 9800 : isPriority ? 3900 : 6200;
  return Math.round(Math.max(minMs, Math.min(maxMs, base * jitter)));
}

/**
 * Natural Poisson-like arrival/departure walk with short-lived momentum waves
 * and multi-person jumps (2..5 at once on busy products, 0..2 on quiet ones).
 */
function stepViewerEntry(entry: ViewerEntry, profile: ViewerProfile): number {
  const current = entry.count;

  // Swiftly converge if time period shifted outside [min, max]
  if (current < profile.min) {
    const gap = profile.min - current;
    return Math.min(profile.min, current + Math.max(1, Math.ceil(gap * 0.55)));
  }
  if (current > profile.max) {
    const gap = current - profile.max;
    return Math.max(profile.max, current - Math.max(1, Math.ceil(gap * 0.55)));
  }

  // Night / ultra-quiet 0..1 Bernoulli behavior
  if (profile.max <= 1) {
    if (current === 0) {
      return Math.random() < Math.max(0.12, profile.target * 0.65) ? 1 : 0;
    }
    return Math.random() < Math.max(0.25, (1 - profile.target) * 0.72) ? 0 : 1;
  }

  // Refresh short-lived traffic wave momentum every 2–4 updates
  if (entry.momentumTicksLeft <= 0) {
    const distFromTarget = profile.target - current;
    // Slight mean reversion + genuine wave direction
    const bias = Math.max(-0.45, Math.min(0.45, distFromTarget / Math.max(3, profile.max - profile.min)));
    entry.momentum = (Math.random() - 0.5 + bias) * 1.4;
    entry.momentumTicksLeft = 2 + Math.floor(Math.random() * 3);
  }
  entry.momentumTicksLeft -= 1;

  // Determine direction (up or down) combining target gravity + current wave momentum
  const diff = profile.target - current;
  let upProb = 0.5 + Math.max(-0.28, Math.min(0.28, diff * 0.08)) + Math.max(-0.24, Math.min(0.24, entry.momentum * 0.25));
  if (current <= profile.min) upProb = 0.92;
  if (current >= profile.max) upProb = 0.08;

  const dir = Math.random() < upProb ? 1 : -1;

  // Realistic step magnitude scaled to current crowd size (so busy items move ±2..±5, not robotic ±1!)
  const r = Math.random();
  let step: number;
  if (profile.max <= 3) {
    step = r < 0.78 ? 1 : 2;
  } else if (current <= 5) {
    step = r < 0.52 ? 1 : r < 0.88 ? 2 : 3;
  } else if (current <= 13) {
    step = r < 0.28 ? 1 : r < 0.68 ? 2 : r < 0.92 ? 3 : 4;
  } else if (current <= 20) {
    step = r < 0.18 ? 1 : r < 0.50 ? 2 : r < 0.82 ? 3 : 4;
  } else {
    step = r < 0.14 ? 1 : r < 0.40 ? 2 : r < 0.72 ? 3 : r < 0.91 ? 4 : 5;
  }

  let next = Math.max(profile.min, Math.min(profile.max, current + dir * step));

  // If clamped to same boundary value, bounce cleanly inward so the counter doesn't freeze at an edge
  if (next === current && profile.max > profile.min) {
    const inwardStep = Math.min(step, profile.max - profile.min);
    next = current === profile.min ? current + Math.max(1, inwardStep) : current - Math.max(1, inwardStep);
  }

  return next;
}

function reconcileAllEntriesImmediate() {
  const ctx = getIstanbulTimeContext();
  const nowMs = Date.now();
  for (const [id, entry] of activeEntries.entries()) {
    const profile = computeViewerProfile(entry.hint, ctx);
    const outOfBand = entry.count < profile.min || entry.count > profile.max;
    const nextCount = outOfBand ? computeInitialCount(entry.hint, profile) : entry.count;
    const changed =
      nextCount !== entry.count ||
      entry.period !== profile.period ||
      entry.archetype !== profile.archetype;

    const prev = entry.count;
    entry.prevCount = prev;
    entry.count = nextCount;
    entry.delta = nextCount - prev;
    entry.period = profile.period;
    entry.archetype = profile.archetype;
    entry.nextUpdateAt = nowMs + rollNextIntervalMs(profile, entry.priorityCount > 0);
    recentSnapshots.set(id, { count: nextCount, updatedAt: nowMs });

    if (changed) {
      const snap: LiveViewerSnapshot = {
        count: nextCount,
        prevCount: prev,
        delta: entry.delta,
        period: profile.period,
        archetype: profile.archetype,
      };
      for (const listener of entry.listeners) {
        listener(snap);
      }
    }
  }
}

function ensureVisibilityListener() {
  if (typeof document === 'undefined' || visibilityListenerAttached) return;
  visibilityListenerAttached = true;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      lastHiddenAt = Date.now();
      return;
    }
    if (lastHiddenAt > 0 && Date.now() - lastHiddenAt > 30_000) {
      reconcileAllEntriesImmediate();
    }
    if (activeEntries.size > 0 && schedulerTimer === null) {
      scheduleHeartbeat();
    }
  });
}

function scheduleHeartbeat() {
  if (typeof window === 'undefined') return;
  if (schedulerTimer !== null || activeEntries.size === 0) return;

  // Lightweight 650ms heartbeat checks individual per-product nextUpdateAt timestamps
  schedulerTimer = window.setTimeout(() => {
    schedulerTimer = null;
    if (typeof document !== 'undefined' && document.hidden) {
      return;
    }

    const tickCtx = getIstanbulTimeContext();
    const nowMs = Date.now();

    for (const [id, entry] of activeEntries.entries()) {
      if (nowMs < entry.nextUpdateAt) continue;

      const profile = computeViewerProfile(entry.hint, tickCtx);
      const isPriority = entry.priorityCount > 0;
      const nextCount = stepViewerEntry(entry, profile);
      const prev = entry.count;
      const changed =
        nextCount !== prev ||
        entry.period !== profile.period ||
        entry.archetype !== profile.archetype;

      entry.prevCount = prev;
      entry.count = nextCount;
      entry.delta = nextCount - prev;
      entry.period = profile.period;
      entry.archetype = profile.archetype;
      entry.nextUpdateAt = nowMs + rollNextIntervalMs(profile, isPriority);
      recentSnapshots.set(id, { count: nextCount, updatedAt: nowMs });

      if (changed) {
        const snap: LiveViewerSnapshot = {
          count: nextCount,
          prevCount: prev,
          delta: entry.delta,
          period: profile.period,
          archetype: profile.archetype,
        };
        for (const listener of entry.listeners) {
          listener(snap);
        }
      }
    }

    if (recentSnapshots.size > 300) {
      const firstKey = recentSnapshots.keys().next().value;
      if (firstKey !== undefined) {
        recentSnapshots.delete(firstKey);
      }
    }

    if (activeEntries.size > 0) {
      scheduleHeartbeat();
    }
  }, 650);
}

function stopSchedulerIfIdle() {
  if (activeEntries.size === 0 && schedulerTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(schedulerTimer);
    schedulerTimer = null;
  }
}

function getOrCreateEntry(hint: LiveViewerProductHint, isPriority: boolean): ViewerEntry {
  const existing = activeEntries.get(hint.id);
  if (existing) {
    existing.hint = hint;
    return existing;
  }

  const ctx = getIstanbulTimeContext();
  const profile = computeViewerProfile(hint, ctx);
  const cached = recentSnapshots.get(hint.id);
  const isCacheFresh = cached !== undefined && Date.now() - cached.updatedAt < 4 * 60_000;
  const startCount =
    isCacheFresh && cached.count >= profile.min && cached.count <= profile.max
      ? cached.count
      : computeInitialCount(hint, profile);

  const nowMs = Date.now();
  const created: ViewerEntry = {
    hint,
    count: startCount,
    prevCount: startCount,
    delta: 0,
    period: profile.period,
    archetype: profile.archetype,
    priorityCount: 0,
    momentum: 0,
    momentumTicksLeft: 0,
    // Stagger first update briskly so the page feels alive right away without lockstep ticks
    nextUpdateAt: nowMs + Math.round(rollNextIntervalMs(profile, isPriority) * (0.4 + Math.random() * 0.7)),
    listeners: new Set(),
  };
  activeEntries.set(hint.id, created);
  recentSnapshots.set(hint.id, { count: startCount, updatedAt: nowMs });
  return created;
}

/**
 * Returns the live simulated viewer count, movement delta, traffic period,
 * and product demand archetype ('silent' | 'quiet' | 'steady' | 'lively' | 'hot').
 */
export function useLiveViewerState(
  product?: LiveViewerProductHint | null,
  options?: { priority?: boolean },
): LiveViewerSnapshot {
  const productId = product?.id ?? '';
  const badge = product?.badge;
  const category = product?.category;
  const price = product?.price;
  const compareAtPrice = product?.compareAtPrice;
  const priority = Boolean(options?.priority);

  const [snapshot, setSnapshot] = useState<LiveViewerSnapshot>(() => {
    const ctx = getIstanbulTimeContext();
    if (!productId) {
      return { count: 0, prevCount: 0, delta: 0, period: ctx.period, archetype: 'silent' };
    }
    const existing = activeEntries.get(productId);
    if (existing) {
      return {
        count: existing.count,
        prevCount: existing.prevCount,
        delta: existing.delta,
        period: existing.period,
        archetype: existing.archetype,
      };
    }
    const hint = { id: productId, badge, category, price, compareAtPrice };
    const profile = computeViewerProfile(hint, ctx);
    const cached = recentSnapshots.get(productId);
    const isCacheFresh = cached !== undefined && Date.now() - cached.updatedAt < 4 * 60_000;
    const count =
      isCacheFresh && cached.count >= profile.min && cached.count <= profile.max
        ? cached.count
        : computeInitialCount(hint, profile);
    return {
      count,
      prevCount: count,
      delta: 0,
      period: profile.period,
      archetype: profile.archetype,
    };
  });

  useEffect(() => {
    if (!productId) {
      setSnapshot({
        count: 0,
        prevCount: 0,
        delta: 0,
        period: getIstanbulTimeContext().period,
        archetype: 'silent',
      });
      return;
    }

    ensureVisibilityListener();
    const entry = getOrCreateEntry(
      { id: productId, badge, category, price, compareAtPrice },
      priority,
    );
    setSnapshot({
      count: entry.count,
      prevCount: entry.prevCount,
      delta: entry.delta,
      period: entry.period,
      archetype: entry.archetype,
    });

    const listener = (next: LiveViewerSnapshot) => {
      setSnapshot(next);
    };

    entry.listeners.add(listener);
    if (priority) {
      entry.priorityCount += 1;
    }
    scheduleHeartbeat();

    return () => {
      entry.listeners.delete(listener);
      if (priority) {
        entry.priorityCount = Math.max(0, entry.priorityCount - 1);
      }
      if (entry.listeners.size === 0) {
        activeEntries.delete(productId);
      }
      stopSchedulerIfIdle();
    };
  }, [productId, badge, category, price, compareAtPrice, priority]);

  return snapshot;
}

/**
 * Registers the current top-10 "En Çok İncelenenler" product IDs (in rank order #1..#10)
 * so their live viewer indicators stay naturally consistent with their popularity rank
 * across every section of the storefront and product detail page.
 */
export function registerMostViewedRanks(productIds: string[]): void {
  const limited = productIds.slice(0, 10);
  const nextKey = limited.join('|');
  if (nextKey === lastRegisteredRankKey) return;

  lastRegisteredRankKey = nextKey;
  mostViewedRankMap.clear();
  limited.forEach((id, idx) => {
    mostViewedRankMap.set(id, idx + 1);
  });

  if (activeEntries.size > 0) {
    reconcileAllEntriesImmediate();
  }
}

const MOST_VIEWED_RANK_FLOORS = [690, 590, 500, 420, 355, 295, 245, 200, 162, 128];

const PEAK_REFERENCE_TIME_CTX: TimeContext = {
  hour: 21,
  minute: 0,
  fractionalHour: 21,
  isWeekend: false,
  period: 'peak',
};

/**
 * Computes customer-facing "X kez incelendi" counts for the homepage "En Çok İncelenenler"
 * shelf so displayed numbers stay strictly descending (#1 > #2 > ... > #10), incorporate real
 * click activity, and remain mathematically coherent with each product's live viewer indicator.
 */
export function computeMostViewedDisplayCounts(
  items: Array<{ product: LiveViewerProductHint; realViewCount: number }>,
): Record<string, number> {
  const count = items.length;
  if (count === 0) return {};

  const values = new Array<number>(count).fill(0);

  for (let idx = count - 1; idx >= 0; idx -= 1) {
    const { product, realViewCount } = items[idx];
    const safeReal = Math.max(0, Math.floor(realViewCount));
    const hash = hashString(`${product.id}:mv-display`);

    // Resolve peak-reference live viewer scale so total views are always ~20-26x live peak viewers
    const profile = computeViewerProfile(product, PEAK_REFERENCE_TIME_CTX, idx + 1);
    const liveMultiplier = idx < 3 ? 23 : idx < 6 ? 20 : 16;
    const liveConsistentFloor = Math.round(profile.target * liveMultiplier) + (hash % 23);

    const rankFloor = MOST_VIEWED_RANK_FLOORS[idx] ?? 120;
    const organicBase = rankFloor + ((hash >>> 5) % 47) + safeReal;

    let candidate = Math.max(organicBase, liveConsistentFloor + safeReal);

    if (idx < count - 1) {
      const nextVal = values[idx + 1];
      const nextReal = Math.max(0, Math.floor(items[idx + 1].realViewCount));
      const minStep =
        idx < 3
          ? 62 + ((hash >>> 9) % 43)
          : idx < 6
            ? 44 + ((hash >>> 9) % 33)
            : 28 + ((hash >>> 9) % 25);
      const realLeadBonus = Math.max(0, Math.min(120, (safeReal - nextReal) * 2));
      candidate = Math.max(candidate, nextVal + minStep + realLeadBonus);
    }

    values[idx] = candidate;
  }

  const map: Record<string, number> = {};
  items.forEach((item, idx) => {
    map[item.product.id] = values[idx];
  });
  return map;
}

/**
 * Convenience hook returning only the live viewer count number.
 */
export function useLiveViewerCount(
  product?: LiveViewerProductHint | null,
  options?: { priority?: boolean },
): number {
  return useLiveViewerState(product, options).count;
}
