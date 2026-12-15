// Pure news/report parsers (no network). Each returns RawNews items and, for the Chinese daily reports, structured
// price observations. Text-based parsing (after htmlToText) is used wherever possible so markup changes don't break it.

export interface RawNews {
  title: string;
  url: string;
  t: string | null; // ISO publication time, null = unknown (caller uses first-seen time and flags it)
  src: string;
  summary?: string;
  lang?: 'en' | 'zh';
  kind?: 'news' | 'flash' | 'report' | 'daily';
  facts?: Record<string, unknown>;
}

export interface RawQuote {
  id: string;
  v: number;
  ts: string; // YYYY-MM-DD or ISO
  src: string;
  low?: number;
  high?: number;
  note: string;
}

const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** HTML → plain text: table cells become " | ", block ends become newlines, scripts/styles removed. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/t[dh]>/gi, ' | ')
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

const pad = (n: number) => String(n).padStart(2, '0');
function mk(y: number, mo: number, d: number, h = 12, mi = 0, tzHours = 0): string | null {
  const ms = Date.UTC(y, mo, d, h, mi) - tzHours * 3600e3;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Loose date parser for listing pages. tzHours = source local offset for wall-clock times (China = 8).
 * Month-day forms without a year take the year of `nowMs` (previous year if that would be in the future).
 */
export function parseLooseDate(s: string, nowMs: number, tzHours = 0): string | null {
  if (!s) return null;
  let m: RegExpExecArray | null;
  const nowY = new Date(nowMs).getUTCFullYear();
  const yearFix = (mo: number, d: number, h: number, mi: number) => {
    let iso = mk(nowY, mo, d, h, mi, tzHours);
    if (iso && Date.parse(iso) > nowMs + 864e5) iso = mk(nowY - 1, mo, d, h, mi, tzHours);
    return iso;
  };
  if ((m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s))) return mk(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[4] ? tzHours : 0);
  if ((m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(s))) return mk(+m[1], +m[2] - 1, +m[3]);
  if ((m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})/i.exec(s))) return mk(+m[3], MON[m[2].toLowerCase()], +m[1]);
  if ((m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/i.exec(s)))
    return mk(+m[3], MON[m[1].toLowerCase()], +m[2], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[4] ? tzHours : 0);
  if ((m = /(\d+)\s*(minute|min|hour|hr|day)s?\s+ago/i.exec(s))) {
    const k = m[2].toLowerCase().startsWith('d') ? 864e5 : m[2].toLowerCase().startsWith('h') ? 3600e3 : 60e3;
    return new Date(nowMs - +m[1] * k).toISOString();
  }
  if ((m = /(?:^|\s)(\d{1,2})\.(\d{2})\s+(\d{2}):(\d{2})/.exec(s))) return yearFix(+m[1] - 1, +m[2], +m[3], +m[4]);
  if ((m = /(\d{1,2})月(\d{1,2})日/.exec(s))) return yearFix(+m[1] - 1, +m[2], 12, 0);
  if ((m = /\[(\d{2})-(\d{2})\]/.exec(s))) return yearFix(+m[1] - 1, +m[2], 12, 0);
  return null;
}

export const isoDate = (iso: string) => iso.slice(0, 10);

function absUrl(href: string, base: string): string {
  try { return new URL(decodeEntities(href), base).toString(); } catch { return ''; }
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const cjk = (s: string) => (s.match(/[\u4e00-\u9fff]/g) || []).length;

/** Generic listing parser: anchors whose href contains `hrefPattern`; date from text around the anchor. */
export function parseHtmlLinks(html: string, baseUrl: string, hrefPattern: string, src: string, nowMs: number, tzHours = 0): RawNews[] {
  const out = new Map<string, RawNews>();
  const re = /<a\b([^>]*?)href=["']([^"'#]+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  const pat = new RegExp(hrefPattern, 'i');
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const href = m[2];
    if (!pat.test(href)) continue;
    const attrs = `${m[1]} ${m[3]}`;
    let title = htmlToText(m[4]).replace(/\s+/g, ' ').trim();
    const ta = /title=["']([^"']{15,300})["']/i.exec(attrs);
    if ((!title || title.length < 15) && ta) title = decodeEntities(ta[1]).trim();
    if (!title || (words(title) < 4 && cjk(title) < 6) || title.length > 300) continue;
    const url = absUrl(href, baseUrl);
    if (!url || out.has(url)) continue;
    const after = htmlToText(html.slice(m.index + m[0].length, m.index + m[0].length + 1500));
    const before = htmlToText(html.slice(Math.max(0, m.index - 700), m.index));
    const t = parseLooseDate(after.slice(0, 400), nowMs, tzHours) ?? parseLooseDate(before.slice(-250), nowMs, tzHours);
    const summary = after.split('\n').map((x) => x.trim()).find((x) => x.length > 60 && !parseLooseDate(x, nowMs) && x !== title);
    out.set(url, { title, url, t, src, summary: summary ? summary.slice(0, 320) : undefined, lang: cjk(title) > 5 ? 'zh' : 'en', kind: 'news' });
  }
  return [...out.values()];
}

/** RSS 2.0 / Atom. Google News titles "Headline - Source" are split; <source> wins for src. */
export function parseRss(xml: string, fallbackSrc: string, googleNews = false): RawNews[] {
  const tag = (b: string, t: string) => { const x = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${t}>`, 'i').exec(b); return x ? decodeEntities(x[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''; };
  const out: RawNews[] = [];
  const blocks = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi), ...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)];
  for (const b of blocks) {
    const blk = b[1];
    let title = tag(blk, 'title');
    if (!title) continue;
    const srcTag = tag(blk, 'source');
    if (googleNews && / - [^-]{2,60}$/.test(title)) title = title.replace(/ - [^-]{2,60}$/, '');
    const link = tag(blk, 'link') || (/<link\b[^>]*href=["']([^"']+)["']/i.exec(blk)?.[1] ?? '');
    const pub = tag(blk, 'pubDate') || tag(blk, 'updated') || tag(blk, 'published') || tag(blk, 'dc:date');
    const ms = pub ? Date.parse(pub) : NaN;
    out.push({ title, url: link, t: Number.isFinite(ms) ? new Date(ms).toISOString() : null, src: srcTag || fallbackSrc, summary: googleNews ? undefined : tag(blk, 'description').slice(0, 320) || undefined, lang: 'en', kind: 'news' });
  }
  return out;
}

export function parseCnbc(json: unknown): RawNews[] {
  const r = (json as { results?: Array<Record<string, unknown>> })?.results || [];
  return r
    .filter((x) => typeof x.url === 'string' && typeof (x['cn:title'] ?? x.title) === 'string')
    .map((x) => ({
      title: String(x['cn:title'] ?? x.title).trim(),
      url: String(x.url),
      t: typeof x.datePublished === 'string' && Number.isFinite(Date.parse(String(x.datePublished).replace(/\+0000$/, 'Z'))) ? new Date(Date.parse(String(x.datePublished).replace(/\+0000$/, 'Z'))).toISOString() : null,
      src: 'CNBC',
      summary: typeof x.description === 'string' ? x.description.slice(0, 320) : undefined,
      lang: 'en' as const,
      kind: 'news' as const,
    }));
}

export function parseTradingView(json: unknown): RawNews[] {
  const items = (json as { items?: Array<Record<string, unknown>> })?.items || [];
  return items
    .filter((x) => typeof x.title === 'string')
    .map((x) => ({
      title: String(x.title).trim(),
      url: typeof x.storyPath === 'string' ? `https://www.tradingview.com${x.storyPath}` : typeof x.link === 'string' ? String(x.link) : 'https://www.tradingview.com/symbols/ALUMINUM/news/',
      t: typeof x.published === 'number' ? new Date(x.published * 1000).toISOString() : null,
      src: `TradingView · ${String(x.source || x.provider || '').slice(0, 40)}`.replace(/ · $/, ''),
      lang: 'en' as const,
      kind: 'news' as const,
    }));
}

/** Mysteel Global (mysteel.net) Vue cards: title attribute + card description + home-card-time (CST). */
export function parseMysteelCards(html: string, pageUrl: string, nowMs: number): RawNews[] {
  const titles = [...html.matchAll(/title="([^"]{10,300})"\s+class="m-title/g)].map((m) => ({ i: m.index ?? 0, t: decodeEntities(m[1]).trim() }));
  const times = [...html.matchAll(/home-card-time[^>]*>\s*([^<]+?)\s*</g)].map((m) => ({ i: m.index ?? 0, t: m[1] }));
  const descs = [...html.matchAll(/<p class="mt-2 mb-3 m-line-2"[^>]*>\s*([\s\S]*?)\s*<\/p>/g)].map((m) => ({ i: m.index ?? 0, t: htmlToText(m[1]) }));
  const out: RawNews[] = [];
  for (const ti of titles) {
    const tm = times.find((x) => x.i > ti.i);
    const ds = descs.find((x) => x.i > ti.i && (!tm || x.i < tm.i));
    out.push({ title: ti.t, url: pageUrl, t: tm ? parseLooseDate(tm.t, nowMs, 8) : null, src: 'Mysteel Global', summary: ds?.t.slice(0, 320), lang: 'en', kind: 'news', facts: { noDirectLink: true } });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- Chinese daily sources
export const CN_REGION: Record<string, { code: string; fa: string }> = {
  广西: { code: 'GX', fa: 'گوانگشی' }, 山东: { code: 'SD', fa: 'شاندونگ' }, 山西: { code: 'SX', fa: 'شانشی' }, 河南: { code: 'HN', fa: 'هنان' },
  贵州: { code: 'GZ', fa: 'گوئیژو' }, 内蒙古: { code: 'NM', fa: 'مغولستان داخلی' }, 新疆: { code: 'XJ', fa: 'سینکیانگ' }, 重庆: { code: 'CQ', fa: 'چونگچینگ' },
  云南: { code: 'YN', fa: 'یوننان' }, 西南: { code: 'SW', fa: 'جنوبغربی' }, 防城港: { code: 'FCG', fa: 'بندر فانگچنگ' }, 青岛港: { code: 'QD', fa: 'بندر چینگدائو' },
  连云港: { code: 'LYG', fa: 'بندر لیانیونگانگ' }, 鲅鱼圈: { code: 'BYQ', fa: 'بندر بایوچوان' },
};
const regionOf = (s: string) => Object.entries(CN_REGION).find(([k]) => s.includes(k));

export interface CnParse { news: RawNews[]; quotes: RawQuote[] }

/** Mysteel 中文 alumina topic page (m.mysteel.com/zta/yanghualvjiage/): index table, flash deals, daily report links. */
export function parseMysteelCnAlumina(html: string, pageUrl: string, nowMs: number): CnParse {
  const text = htmlToText(html);
  const news: RawNews[] = [];
  const quotes: RawQuote[] = [];
  // 1) price index table (电解铝 / 氧化铝 / 铝土矿, CNY/t)
  const idxPart = text.includes('价格指数') ? text.slice(text.indexOf('价格指数')) : text;
  const IDX: Record<string, string> = { 电解铝: 'MYS_AL_IDX', 氧化铝: 'MYS_AO_IDX', 铝土矿: 'MYS_BAUX_IDX' };
  for (const m of idxPart.matchAll(/(电解铝|氧化铝|铝土矿)[\s|]+(\d{3,6}(?:\.\d+)?)[\s|]+([-+]?\d+(?:\.\d+)?)[\s|]+(\d{2})-(\d{2})/g)) {
    const d = parseLooseDate(`[${m[4]}-${m[5]}]`, nowMs, 8);
    if (d && !quotes.some((q) => q.id === IDX[m[1]])) quotes.push({ id: IDX[m[1]], v: +m[2], ts: isoDate(d), src: 'MYSTEEL_CN', note: `Mysteel 价格指数 ${m[1]} (日变动 ${m[3]})` });
  }
  // 2) aggregate AO-1 market range
  const rg = /(\d{4}-\d{2}-\d{2})\s*下次更新时间[\s\S]{0,60}?最低价[：:]\s*(\d+)\s*最高价[：:]\s*(\d+)/.exec(text);
  // 3) flash news (时间戳 + 内容)
  const flashRe = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+([\s\S]*?)(?=\s\d{4}-\d{2}-\d{2} \d{2}:\d{2}\s|\n\s*-?\s*\d{1,2}月\d{1,2}日|氧化铝价格指数|$)/g;
  for (const m of text.matchAll(flashRe)) {
    const body = m[2].replace(/\s+/g, ' ').trim().slice(0, 700);
    if (body.length < 15) continue;
    const t = parseLooseDate(m[1], nowMs, 8);
    const br = /【([^】]{4,80})】/.exec(body);
    const facts: Record<string, unknown> = {};
    const deal = /([\u4e00-\u9fff]{2,4}?)(?:港口)?区域成交([\d.]+)万吨现货氧化铝[，,]成交价格为(\d+)(?:[-–~](\d+))?元\/吨[（(]出厂价[）)]/.exec(body);
    if (deal && t) {
      const rk = regionOf(deal[1]);
      const reg = rk?.[1];
      const lo = +deal[3];
      const hi = deal[4] ? +deal[4] : lo;
      facts.deal = { region: rk?.[0] ?? deal[1], regionFa: reg?.fa, kt: Math.round(+deal[2] * 10 * 1000) / 1000, low: lo, high: hi, basis: 'EXW' };
      if (reg) quotes.push({ id: `AO_DEAL_${reg.code}`, v: (lo + hi) / 2, low: lo, high: hi, ts: isoDate(t), src: 'MYSTEEL_CN', note: `Mysteel 成交 ${deal[1]} ${deal[2]}万吨 ${lo}-${hi}元/吨 出厂价 (v = میانهٔ بازه، [فرض])` });
    }
    const fob = /西澳FOB\s*([\d.]+)\s*美元\/吨的价格成交([\d.]+)万吨/.exec(body);
    if (fob && t) {
      quotes.push({ id: 'WA_FOB', v: +fob[1], ts: isoDate(t), src: 'MYSTEEL_CN', note: `Mysteel 海外成交 西澳FOB ${fob[1]}美元/吨 ${fob[2]}万吨 (معامله، نه ارزیابی)` });
      facts.fobDeal = { usd: +fob[1], kt: Math.round(+fob[2] * 10 * 1000) / 1000 };
    }
    news.push({ title: br ? br[1] : body.slice(0, 70), url: pageUrl, t, src: 'Mysteel (中文)', summary: body.slice(0, 400), lang: 'zh', kind: 'flash', facts });
  }
  // 4) daily regional report links (titles only; contents mostly behind login)
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const title = htmlToText(m[2]).trim();
    if (!/氧化铝(?:价格行情|价格汇总|远期现货)|月评|周评|液碱|烧碱/.test(title) || title.length > 80) continue;
    const t = parseLooseDate(title, nowMs, 8) ?? parseLooseDate(htmlToText(html.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 120)), nowMs, 8);
    const reg = regionOf(title);
    news.push({ title, url: absUrl(m[1], pageUrl), t, src: 'Mysteel (中文)', lang: 'zh', kind: 'report', facts: reg ? { region: reg[0], regionFa: reg[1].fa } : {} });
  }
  if (rg) news.push({ title: `Mysteel AO-1 市场价格 ${rg[1]}: ${rg[2]}–${rg[3]} 元/吨`, url: pageUrl, t: mk(+rg[1].slice(0, 4), +rg[1].slice(5, 7) - 1, +rg[1].slice(8, 10)), src: 'Mysteel (中文)', lang: 'zh', kind: 'daily', facts: { aoRange: { low: +rg[2], high: +rg[3], date: rg[1] } } });
  return { news, quotes };
}

const CN_SIGNALS: Array<[RegExp, string]> = [
  [/过剩/, 'مازاد عرضه'], [/短缺|紧张|偏紧/, 'کمبود/تنگی عرضه'], [/累库/, 'انباشت موجودی (افزایش انبار)'], [/去库|库存见底|降库/, 'کاهش موجودی'],
  [/下滑|回落|下跌|走弱|偏弱|下行/, 'روند کاهشی قیمت'], [/(?<!基差)(上涨|走强|反弹|上行)/, 'روند افزایشی قیمت'], [/震荡/, 'نوسان در محدوده'],
  [/出口窗口[^。；]{0,6}打开/, 'پنجرهٔ صادرات چین باز است'], [/进口窗口[^。；]{0,6}打开/, 'پنجرهٔ واردات چین باز است'],
  [/卖出保值|逢高卖出/, 'پیشنهاد کارگزار: فروش در قیمتهای بالا برای پوشش ریسک'], [/逢低[^。；]{0,8}采购|逢低买入/, 'خرید در افتها'],
  [/成本支撑[^。；]{0,4}(松动|减弱)/, 'حمایت هزینهٔ تولید ضعیف شده'], [/成本支撑/, 'هزینهٔ تولید از قیمت حمایت میکند'],
  [/几内亚/, 'گینه (عرضهٔ بوکسیت)'], [/加息|降息|议息/, 'سیاست پولی آمریکا (نرخ بهره)'], [/挤仓|升水/, 'تنگی/پریمیوم بازار نقدی'],
];
export function cnSignals(s: string): string[] {
  return [...new Set(CN_SIGNALS.filter(([re]) => re.test(s)).map(([, fa]) => fa))];
}

/** Sina / 华泰期货 "铝日报" daily: SMM spot & provincial alumina prices, inventories, strategy paragraphs. */
export function parseSinaDaily(html: string, pageUrl: string, nowMs: number): CnParse {
  const text = htmlToText(html);
  const news: RawNews[] = [];
  const quotes: RawQuote[] = [];
  const title = (/<title>([^<]+)<\/title>/i.exec(html)?.[1] ?? text.split('\n')[0]).replace(/[_|].*$/, '').trim();
  const pub = parseLooseDate(text.slice(0, 200), nowMs, 8);
  const dataDate = /(\d{4}-\d{2}-\d{2})\s*SMM氧化铝/.exec(text)?.[1] ?? /截止(\d{4}-\d{2}-\d{2})/.exec(text)?.[1] ?? /(\d{4}-\d{2}-\d{2})/.exec(text)?.[1] ?? (pub ? isoDate(pub) : null);
  if (!dataDate) return { news, quotes };
  const q = (id: string, v: number, note: string) => { if (Number.isFinite(v)) quotes.push({ id, v, ts: dataDate, src: 'SINA_SMM', note: `${note} · 华泰期货铝日报 (Sina) · داده SMM` }); };
  const facts: Record<string, unknown> = { dataDate };
  let m: RegExpExecArray | null;
  if ((m = /华东A00铝价(\d+)元\/吨/.exec(text))) { q('CN_SPOT', +m[1], 'SMM 华东A00铝价'); facts.cnSpotEast = +m[1]; }
  if ((m = /中原[^；;。]*?升贴水较上一交易日变化(-?\d+)元\/吨至(-?\d+)元\/吨/.exec(text))) { q('CN_PREM', +m[2], 'SMM 中原铝现货升贴水'); facts.cnPremCentral = +m[2]; }
  if ((m = /华东铝现货升贴水(-?\d+)元\/吨/.exec(text))) facts.cnPremEast = +m[1];
  if ((m = /社会库存([\d.]+)万吨/.exec(text))) { q('CN_AL_SOCIAL', +m[1] * 10, `SMM 电解铝锭社会库存 ${m[1]}万吨 (×10 → kt)`); facts.socialKt = +m[1] * 10; }
  const prov: Record<string, number> = {};
  for (const p of text.matchAll(/(山西|山东|河南|广西|贵州)价格录得(\d+)元\/吨/g)) {
    const reg = CN_REGION[p[1]];
    q(`SMM_AO_${reg.code}`, +p[2], `SMM 氧化铝${p[1]}价格`);
    prov[reg.fa] = +p[2];
  }
  if (Object.keys(prov).length) facts.aoProvinces = prov;
  if ((m = /澳洲氧化铝FOB价格录得([\d.]+)美元\/吨/.exec(text))) { q('WA_FOB', +m[1], 'SMM 澳洲氧化铝FOB'); facts.waFob = +m[1]; }
  if ((m = /氧化铝主力合约开于(\d+)元\/吨，收于(\d+)元\/吨/.exec(text))) facts.aoFut = { open: +m[1], close: +m[2] };
  if ((m = /沪铝主力合约开于(\d+)元\/吨，收于(\d+)元\/吨/.exec(text))) facts.alFut = { open: +m[1], close: +m[2] };
  const aoPara = /氧化铝[：:]((?:(?!\n风险)[\s\S]){20,900}?)(?=\n|风险|$)/.exec(text.slice(text.indexOf('策略分析') >= 0 ? text.indexOf('策略分析') : 0))?.[1]?.trim();
  const alPara = /电解铝[：:]((?:(?!\n)[\s\S]){20,900}?)(?=\n|氧化铝[：:]|$)/.exec(text.slice(text.indexOf('策略分析') >= 0 ? text.indexOf('策略分析') : 0))?.[1]?.trim();
  // the broker's conclusion is the sentence with 预计 (expected); signals are read from it first
  const outlook = (p: string) => { const ss = p.split(/[。；]/); return ss.find((x) => /预计/.test(x)) || ss.find((x) => /预期[^落]/.test(x)) || ''; };
  const sigOf = (p: string) => { const o = outlook(p); const s = cnSignals(o); return (s.length ? s : cnSignals(p)).slice(0, 5); };
  if (aoPara) { facts.aoView = aoPara; facts.aoOutlook = outlook(aoPara) || undefined; facts.aoSignals = sigOf(aoPara); }
  if (alPara) { facts.alView = alPara; facts.alOutlook = outlook(alPara) || undefined; facts.alSignals = sigOf(alPara); }
  news.push({ title: title || '铝日报', url: pageUrl, t: pub ?? `${dataDate}T04:00:00.000Z`, src: 'Sina · 华泰期货', summary: (aoPara || alPara || '').slice(0, 400), lang: 'zh', kind: 'daily', facts });
  return { news, quotes };
}
