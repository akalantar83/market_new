// Terminal page "market focus": ONLY the series the user asked for, each with its 7-day and 30-day daily series and
// the trend change over both windows. Shared by the Node gateway (server.ts → GET /api/focus) and the Worker (sites/app.ts).
// A row whose source has no data shows a grey note explaining why (never a made-up number).

import type { Hub } from './hub.ts';

export interface FocusDef {
  key: string;
  label: string;
  sub: string;
  unit: string;
  ids: string[]; // first id that has data wins
  extras?: Array<{ ids: string[]; label: string; unit: string }>;
  emptyNote?: string; // shown when none of the ids has data
}

const SMM_AO_IDS = ['SMM_AO', 'SMM_AO_SD', 'SMM_AO_SX', 'SMM_AO_HN', 'SMM_AO_GX', 'SMM_AO_GZ'];
const AO_DEAL_IDS = ['AO_DEAL_GX', 'AO_DEAL_SD', 'AO_DEAL_SX', 'AO_DEAL_HN', 'AO_DEAL_GZ', 'AO_DEAL_NM', 'AO_DEAL_XJ'];

export const ID_LABEL: Record<string, string> = {
  SMM_AO: 'شاخص ملی SMM', SMM_AO_SD: 'SMM شاندونگ', SMM_AO_SX: 'SMM شانشی', SMM_AO_HN: 'SMM هنان', SMM_AO_GX: 'SMM گوانگشی', SMM_AO_GZ: 'SMM گوئیژو',
  AO_DEAL_GX: 'معامله گوانگشی', AO_DEAL_SD: 'معامله شاندونگ', AO_DEAL_SX: 'معامله شانشی', AO_DEAL_HN: 'معامله هنان', AO_DEAL_GZ: 'معامله گوئیژو', AO_DEAL_NM: 'معامله مغولستان داخلی', AO_DEAL_XJ: 'معامله سینکیانگ',
};

export const FOCUS_DEFS: FocusDef[] = [
  { key: 'us_rate', label: 'نرخ بهرهٔ آمریکا', sub: 'NY Fed EFFR / FRED DFF', unit: '%', ids: ['US_FFR'] },
  { key: 'ust10', label: 'بازده اوراق ۱۰سالهٔ آمریکا', sub: 'US Treasury 10 Yr / Yahoo ^TNX', unit: '%', ids: ['UST10'] },
  { key: 'shfe_ao', label: 'آتی (فیوچرز) آلومینای بورس شانگهای', sub: 'SHFE AO قرارداد اصلی · Sina', unit: 'CNY/t', ids: ['SHFE_AO'] },
  {
    key: 'shfe_ao_offer', label: 'آلومینای بورس شانگهای: قیمت عرضه و حجم روز', sub: 'SHFE AO · قیمت خرید/فروش (bid/ask) لحظهٔ آخر', unit: 'CNY/t', ids: ['SHFE_AO'],
    extras: [
      { ids: ['SHFE_AO_VOL'], label: 'حجم معاملات روز (قرارداد اصلی)', unit: 'lots' },
      { ids: ['AO_WARRANT'], label: 'آلومینای ثبتشده در انبار بورس (وارانت)', unit: 't' },
    ],
  },
  { key: 'lme_3m', label: 'آتی (فیوچرز) آلومینیوم بورس لندن ۳ماهه', sub: 'LME 3M · Westmetall / MetalCharts / Sina', unit: 'USD/t', ids: ['LME_3M'] },
  { key: 'lme_cash', label: 'قیمت روز (نقدی) آلومینیوم بورس لندن', sub: 'LME Cash-Settlement · Westmetall', unit: 'USD/t', ids: ['LME_CASH'] },
  {
    key: 'lme_stock', label: 'حجم آلومینیوم عرضهشده در بورس لندن (موجودی انبار روز)', sub: 'LME stock · Westmetall — حجم معاملات روزانهٔ LME رایگان منتشر نمیشود', unit: 't', ids: ['LME_STOCK'],
    extras: [{ ids: ['LME_CANCEL'], label: 'وارانت ابطالشده (در حال خروج)', unit: 't' }],
  },
  { key: 'smm_ao', label: 'آلومینا — SMM', sub: 'SMM (از گزارش روزانهٔ 华泰期货 در Sina یا فایل drop/)', unit: 'CNY/t', ids: SMM_AO_IDS,
    emptyNote: 'هنوز دادهٔ SMM دریافت نشده (گزارش روزانهٔ Sina خوانده نشده یا SMM_AO در drop/ نیست)' },
  { key: 'smm_al', label: 'آلومینیوم — SMM', sub: 'SMM 华东 A00 (از گزارش روزانهٔ 华泰期货 در Sina)', unit: 'CNY/t', ids: ['CN_SPOT'],
    emptyNote: 'هنوز قیمت A00 از SMM دریافت نشده' },
  { key: 'mysteel_ao', label: 'آلومینا — Mysteel', sub: 'شاخص قیمت آلومینای Mysteel (m.mysteel.com)', unit: 'CNY/t', ids: ['MYS_AO_IDX'],
    extras: [{ ids: AO_DEAL_IDS, label: 'معاملهٔ واقعی درب کارخانه (میانهٔ بازه)', unit: 'CNY/t' }],
    emptyNote: 'هنوز صفحهٔ آلومینای Mysteel خوانده نشده' },
  { key: 'mysteel_al', label: 'آلومینیوم — Mysteel', sub: 'شاخص قیمت آلومینیوم (电解铝) Mysteel', unit: 'CNY/t', ids: ['MYS_AL_IDX'], emptyNote: 'هنوز صفحهٔ Mysteel خوانده نشده' },
  { key: 'alibaba_ao', label: 'آلومینا — Alibaba', sub: 'Alibaba / 1688 (ورود دستی یا drop/ با شناسهٔ ALIBABA_AO)', unit: 'USD/t', ids: ['ALIBABA_AO'],
    emptyNote: 'Alibaba/1688 قیمت مرجع عمومی منتشر نمیکند و صفحاتش پشت ورود و ضدربات است؛ قیمت پیشنهادی فروشنده را با شناسهٔ ALIBABA_AO در drop/ یا ورود دستی ثبت کنید' },
  { key: 'alibaba_al', label: 'آلومینیوم — Alibaba', sub: 'Alibaba / 1688 (ورود دستی یا drop/ با شناسهٔ ALIBABA_AL)', unit: 'USD/t', ids: ['ALIBABA_AL'],
    emptyNote: 'Alibaba/1688 قیمت مرجع عمومی منتشر نمیکند؛ قیمت پیشنهادی فروشنده را با شناسهٔ ALIBABA_AL ثبت کنید' },
];

interface Q { v: number; src: string; ts: string; t: number; bid?: number; ask?: number; delayed?: boolean }

function bestQuote(hub: Hub, id: string): Q | null {
  const per = hub.latest.get(id);
  if (!per) return null;
  let best: Q | null = null;
  for (const [src, q] of per.entries()) {
    if (!Number.isFinite(q.v) || src.toUpperCase().startsWith('SIM')) continue;
    if (!best || q.ts_epoch * 1000 > best.t) best = { v: q.v, src, ts: q.ts, t: q.ts_epoch * 1000, bid: q.bid, ask: q.ask, delayed: q.delayed };
  }
  return best;
}

type Pt = [string, number, string];
const dayAgo = (now: number, n: number) => new Date(now - n * 86400_000).toISOString().slice(0, 10);

/** change from the last point on/before `target` to the last point */
export function changeOf(pts: Pt[], target: string): { pct: number | null; delta: number | null } {
  if (pts.length < 2) return { pct: null, delta: null };
  const last = pts[pts.length - 1][1];
  let base: number | null = null;
  for (const p of pts) if (p[0] <= target) base = p[1];
  if (base === null) base = pts[0][1];
  return {
    pct: base !== 0 ? Number((((last - base) / Math.abs(base)) * 100).toFixed(2)) : null,
    delta: Number((last - base).toFixed(3)),
  };
}

function pick(hub: Hub, ids: string[]) {
  for (const id of ids) {
    const pts = hub.store.history(id, 40).filter((p) => !String(p[2]).toUpperCase().startsWith('SIM') && !String(p[2]).toUpperCase().startsWith('SNAPSHOT'));
    const q = bestQuote(hub, id);
    if (pts.length || (q && !q.src.toUpperCase().startsWith('SNAPSHOT'))) return { id, pts, q };
  }
  return null;
}

export function focusPayload(hub: Hub, sources: unknown = null, nowMs = Date.now()) {
  const t7 = dayAgo(nowMs, 7);
  const t30 = dayAgo(nowMs, 30);
  const block = (ids: string[]) => {
    const p = pick(hub, ids);
    if (!p) return null;
    const last = p.pts[p.pts.length - 1] ?? null;
    const c7 = changeOf(p.pts, t7);
    const c30 = changeOf(p.pts, t30);
    return {
      id: p.id,
      idLabel: ID_LABEL[p.id] ?? p.id,
      latest: p.q?.v ?? (last ? last[1] : null),
      src: p.q?.src ?? (last ? last[2] : null),
      asOf: p.q?.ts ?? (last ? last[0] : null),
      delayed: p.q?.delayed ?? false,
      bid: p.q?.bid ?? null,
      ask: p.q?.ask ?? null,
      series7: p.pts.filter((x) => x[0] >= t7).map((x) => [x[0], x[1]] as [string, number]),
      series30: p.pts.filter((x) => x[0] >= t30).map((x) => [x[0], x[1]] as [string, number]),
      change7: c7.pct, change30: c30.pct, delta7: c7.delta, delta30: c30.delta, points: p.pts.length,
    };
  };
  const rows = FOCUS_DEFS.map((def) => {
    const m = block(def.ids);
    if (!m || m.latest === null) {
      return { key: def.key, label: def.label, sub: def.sub, unit: def.unit, status: 'off', note: def.emptyNote ?? 'دادهٔ این منبع در ۳۰ روز گذشته ثبت نشده است',
        latest: null, src: null, asOf: null, series7: [], series30: [], change7: null, change30: null, delta7: null, delta30: null, points: 0, extra: null, extras: [] };
    }
    const extras = (def.extras || []).map((x) => { const b = block(x.ids); return b ? { label: `${x.label}${x.ids.length > 1 ? ` · ${b.idLabel}` : ''}`, unit: x.unit, ...b } : null; }).filter(Boolean);
    return {
      key: def.key, label: def.label, sub: def.ids.length > 1 ? `${def.sub} · ${m.idLabel}` : def.sub, unit: def.unit, status: 'ok', note: '', ...m,
      extra: extras[0] ?? null, // legacy single-extra field (older dashboard builds)
      extras,
    };
  });
  const ranking = rows
    .filter((r) => r.status === 'ok' && r.change30 !== null)
    .sort((a, b) => Math.abs(b.change30 as number) - Math.abs(a.change30 as number))
    .map((r) => ({ key: r.key, label: r.label, unit: r.unit, change7: r.change7, change30: r.change30 }));
  return { generatedAt: new Date(nowMs).toISOString(), window: { from: t30, to: dayAgo(nowMs, 0) }, rows, ranking, sources };
}
