// Commodity relevance (aluminium / alumina), importance ranking by the user's source order, cross-source de-duplication
// and a rule-based plain-Persian gist. Pure functions; used by the news adapter (tagging) and the analysis engine.

import { scoreHeadlineSentiment } from '../utils/sentiment.ts';
import { cnSignals } from './parse.ts';

export type Commodity = 'aluminium' | 'alumina';

export interface SourcePrio {
  id: string;
  name: string;
  prio: Partial<Record<Commodity, number>>; // 1 = most important (user's ranking); missing = "common" source
  strict?: boolean; // general-news source: the term must be in the title
}

export interface NewsLikeTagged {
  t: string;
  title: string;
  src: string;
  url: string;
  summary?: string;
  srcId?: string;
  lang?: string;
  kind?: string;
  facts?: Record<string, unknown>;
  dateKnown?: boolean;
}

export interface DigestItem {
  commodity: Commodity;
  title: string;
  url: string;
  src: string;
  srcId: string;
  t: string;
  dateKnown: boolean;
  ageDays: number;
  score: number;
  prio: number | null;
  relevance: number;
  topic: string;
  direction: 'up' | 'down' | 'mixed' | 'unclear';
  gist: string;
  alsoIn: string[];
  lang: string;
  kind: string;
  facts?: Record<string, unknown>;
  srcName?: string;
}

const RE_ALUMINA_STRONG = /\balumina\b|氧化铝|\bAl2O3\b/i;
const RE_BAUXITE = /bauxite|铝土矿/i;
const RE_BAUX_TO_AO = /alumina|refiner|氧化铝|feedstock|ore (cost|price|supply) (to|for) refiner|矿石成本|原料/i;
const RE_ALUMINIUM = /\balumin(i)?um\b|电解铝|沪铝|铝锭|(?<!氧化)铝价|\bLME al\b|\bsmelter|primary metal|\bA00\b|铝日报/i;
const RE_NOISE = /\b(foil (recipe|hack)|cookware|aluminum (cans?|bottle) recycling tips|aluminium windows?)\b/i;

/** relevance in [0,1] for one commodity; 0 = not relevant. Bauxite counts for alumina only with an alumina link. */
export function relevance(n: { title: string; summary?: string }, c: Commodity, strict = false): number {
  const T = n.title || '';
  const S = n.summary || '';
  if (RE_NOISE.test(T)) return 0;
  if (c === 'alumina') {
    if (RE_ALUMINA_STRONG.test(T)) return 1;
    if (RE_BAUXITE.test(T)) return RE_BAUX_TO_AO.test(`${T} ${S}`) ? 0.8 : 0; // bauxite without alumina impact → excluded
    if (strict) return 0;
    if (RE_ALUMINA_STRONG.test(S)) return 0.6;
    return 0;
  }
  if (RE_ALUMINIUM.test(T)) return 1;
  if (strict) return 0;
  const hits = (S.match(new RegExp(RE_ALUMINIUM.source, 'gi')) || []).length;
  return hits >= 2 ? 0.6 : hits === 1 ? 0.4 : 0;
}

const TOPICS: Array<[RegExp, string]> = [
  [/squeez|backwardation|warrant|lending|spread cap|LME (stock|inventor|intervention)|挤仓|仓单/i, 'ساختار بازار و انبارهای LME'],
  [/tariff|sanction|section 232|CBAM|duty|export (tax|ban)|关税|制裁/i, 'تعرفه و تحریم'],
  [/guinea|bauxite|几内亚|铝土矿/i, 'بوکسیت و گینه'],
  [/refiner|alumina (output|production|capacity)|氧化铝厂|投产|复产/i, 'ظرفیت و تولید پالایشگاه آلومینا'],
  [/smelter|restart|curtail|outage|shut|potline|电解铝厂|减产/i, 'تولید ذوبگرها (عرضهٔ فلز)'],
  [/china|chinese|shfe|shanghai|国内|沪铝|上期所/i, 'بازار و سیاست چین'],
  [/premium|midwest|rotterdam|MJP|升贴水|升水/i, 'پریمیوم فیزیکی'],
  [/\bfed\b|rate (hike|cut)|dollar|inflation|demand|PMI|tariff relief|加息|降息/i, 'کلان و تقاضا'],
  [/freight|shipping|vessel|port|港口|海运/i, 'حمل و لجستیک'],
  [/price|prices|\$\d|元\/吨|价格|成交/i, 'قیمت و معاملات'],
];
export const topicOf = (s: string) => TOPICS.find(([re]) => re.test(s))?.[1] ?? 'سایر';

const UP = /shortage|deficit|tight|squeez|outage|curtail|disrupt|sanction|rall(y|ies)|surge|jump|climb|rise|rises|gain|record high|backwardation surges|短缺|减产|上涨|走强|去库/i;
const DOWN = /surplus|oversupply|glut|slide|slump|fall|falls|drop|decline|tumble|eas(e|es|ing) squeeze|restart|new capacity|inventory (build|rise)|bearish|过剩|累库|下滑|下跌|回落|走弱/i;

export function dirFromSignals(sig: string[]): DigestItem['direction'] {
  const s = sig.join(' ');
  const u = /افزایشی|کمبود|کاهش موجودی/.test(s);
  const d = /کاهشی|مازاد|انباشت/.test(s);
  return u && d ? 'mixed' : u ? 'up' : d ? 'down' : 'unclear';
}

export function direction(n: { title: string; summary?: string; lang?: string }): DigestItem['direction'] {
  const txt = `${n.title} ${n.summary || ''}`;
  if (n.lang === 'zh') return dirFromSignals(cnSignals(txt));
  const u = UP.test(n.title);
  const d = DOWN.test(n.title);
  if (u && d) return 'mixed';
  if (u) return 'up';
  if (d) return 'down';
  const s = scoreHeadlineSentiment(n.title, n.summary || '');
  return s.label === 'bull' ? 'up' : s.label === 'bear' ? 'down' : 'unclear';
}

const DIR_FA: Record<DigestItem['direction'], (c: string) => string> = {
  up: (c) => `احتمالاً قیمت ${c} را بالا میبرد`,
  down: (c) => `احتمالاً قیمت ${c} را پایین میآورد`,
  mixed: (c) => `اثرش بر قیمت ${c} دوطرفه است`,
  unclear: (c) => `اثر مستقیمش بر قیمت ${c} روشن نیست`,
};
const topicFa = (t: string) => (t === 'سایر' ? 'خبر عمومی بازار' : `خبر دربارهٔ ${t}`);
const C_FA: Record<Commodity, string> = { aluminium: 'آلومینیوم', alumina: 'آلومینا' };

/** Rule-based plain Persian one-liner. Numbers come only from parsed facts (validated with the evidence pack). */
export function gist(n: NewsLikeTagged, c: Commodity, dir: DigestItem['direction'], topic: string): string {
  const f = n.facts || {};
  const deal = f.deal as { regionFa?: string; region?: string; kt?: number; low?: number; high?: number } | undefined;
  if (deal) return `معاملهٔ نقدی آلومینا در ${deal.regionFa ?? deal.region}: ${deal.kt} هزار تن به قیمت ${deal.low === deal.high ? deal.low : `${deal.low} تا ${deal.high}`} یوان/تن درب کارخانه.`;
  const fob = f.fobDeal as { usd?: number; kt?: number } | undefined;
  if (fob) return `معاملهٔ صادراتی آلومینای غرب استرالیا: ${fob.kt} هزار تن به قیمت FOB ${fob.usd} دلار/تن.`;
  if (n.kind === 'daily' && f.dataDate) {
    const sig = ((c === 'alumina' ? f.aoSignals : f.alSignals) as string[] | undefined) || [];
    return `گزارش روزانهٔ کارگزار چینی (دادهٔ ${f.dataDate})${sig.length ? `؛ نکات اصلی: ${sig.join('، ')}` : ''}.`;
  }
  if (n.kind === 'report') return `گزارش قیمت روزانهٔ Mysteel${(f.regionFa as string) ? ` برای ${f.regionFa}` : ''} (جزئیات معمولاً نیاز به اشتراک دارد).`;
  if (n.lang === 'zh') {
    const sig = cnSignals(`${n.title} ${n.summary || ''}`);
    return `${topicFa(topic)} (منبع چینی)${sig.length ? `؛ نشانهها: ${sig.join('، ')}` : ''}. ${DIR_FA[dir](C_FA[c])}.`;
  }
  return `${topicFa(topic)}. ${DIR_FA[dir](C_FA[c])}.`;
}

const PUB: Array<[RegExp, string]> = [
  [/shanghai metals|metal\.com|\bSMM\b/i, 'smm'], [/al ?circle/i, 'alcircle'], [/aluminium (international )?today/i, 'aluminiumtoday'],
  [/s&p global|platts/i, 'spglobal'], [/mysteel/i, 'mysteel'], [/tradingview/i, 'tradingview'], [/\bcnbc\b/i, 'cnbc'],
  [/fastmarkets/i, 'fastmarkets'], [/mining ?weekly/i, 'miningweekly'], [/investing\.com/i, 'investing'], [/trading ?economics/i, 'tradingeconomics'],
];
/** map a publisher name (legacy RSS / Google News items) to a configured source id */
export const srcIdFromPublisher = (src: string): string => PUB.find(([re]) => re.test(src || ''))?.[1] ?? '';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2);
function similar(a: string, b: string): boolean {
  const A = new Set(norm(a));
  const B = new Set(norm(b));
  if (A.size < 3 || B.size < 3) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size) >= 0.7;
}

const IMPACT = /price|supply|output|outage|sanction|tariff|policy|inventor|stock|LME|SHFE|China|Guinea|refiner|smelter|deficit|surplus|export|import|cost|premium|价格|成交|库存|减产|投产|出口/i;

export function prioWeight(prio: number | null | undefined): number {
  if (!prio) return 0.45; // common source (not ranked by the user for this commodity)
  return Math.max(0.4, 1 - 0.06 * (prio - 1));
}

/** Build the ranked digest for one commodity. score = source weight × relevance × recency × impact (all disclosed). */
export function digest(items: NewsLikeTagged[], sources: SourcePrio[], c: Commodity, nowMs: number, opts: { maxAgeDays?: number; limit?: number; halfLifeDays?: number; perSource?: number } = {}): DigestItem[] {
  const maxAge = opts.maxAgeDays ?? 14;
  const half = opts.halfLifeDays ?? 3;
  const sMap = new Map(sources.map((s) => [s.id, s]));
  const cands: DigestItem[] = [];
  for (const n of items) {
    const sid = n.srcId || srcIdFromPublisher(n.src);
    const src = sMap.get(sid) ?? null;
    const rel = relevance(n, c, src?.strict ?? false);
    if (rel <= 0) continue;
    const ms = Date.parse(n.t);
    if (!Number.isFinite(ms)) continue;
    const ageDays = Math.max(0, (nowMs - ms) / 864e5);
    if (ageDays > maxAge) continue;
    const prio = src?.prio?.[c] ?? null;
    const recency = Math.pow(0.5, ageDays / half);
    const f = n.facts || {};
    const impact = IMPACT.test(`${n.title}`) || f.deal || f.fobDeal || f.dataDate ? 1.25 : 1;
    const dateFactor = n.dateKnown === false ? 0.8 : 1;
    const topic = topicOf(`${n.title} ${n.summary || ''}`);
    const dailySig = n.kind === 'daily' ? ((c === 'alumina' ? n.facts?.aoSignals : n.facts?.alSignals) as string[] | undefined) : undefined;
    const dir = dailySig ? dirFromSignals(dailySig) : direction(n);
    cands.push({
      commodity: c, title: n.title, url: n.url, src: n.src, srcId: sid, t: new Date(ms).toISOString(), dateKnown: n.dateKnown !== false, ageDays,
      score: prioWeight(prio) * rel * recency * impact * dateFactor, prio, relevance: rel, topic, direction: dir, gist: gist(n, c, dir, topic), alsoIn: [],
      srcName: src?.name,
      lang: n.lang || 'en', kind: n.kind || 'news', facts: n.facts,
    });
  }
  // de-duplicate across sources: keep the higher-scored copy, record the others
  cands.sort((a, b) => b.score - a.score);
  const out: DigestItem[] = [];
  for (const x of cands) {
    const dup = out.find((y) => y.kind === x.kind && similar(y.title, x.title));
    if (dup) { if (!dup.alsoIn.includes(x.src) && dup.src !== x.src) dup.alsoIn.push(x.src); continue; }
    out.push(x);
  }
  // diversity: at most `perSource` items per source in the leading block, the rest follow in score order
  const cap = opts.perSource ?? 3;
  const n: Record<string, number> = {};
  const lead: DigestItem[] = [];
  const rest: DigestItem[] = [];
  for (const x of out) { const k = x.srcId || x.src; n[k] = (n[k] || 0) + 1; (n[k] <= cap ? lead : rest).push(x); }
  return [...lead, ...rest].slice(0, opts.limit ?? 40);
}
