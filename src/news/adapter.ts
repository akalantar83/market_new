// News feeds adapter: fetches the user-ranked aluminium/alumina sources (config.yaml → adapters.newsfeeds.sources),
// parses them with src/news/parse.ts, tags them, and publishes news + structured Chinese daily prices into the Hub.
// Politeness: per-source interval (≥ 15 min), one request at a time, browser UA. Only headline, link, date and a short
// snippet are stored (no full-text copying); paid content is never bypassed. If a site blocks direct fetches (403/JS-only),
// the configured fallback (Google News RSS for that site) is used and the status says so.

import { Adapter } from '../adapters.ts';
import { utcnow } from '../hub.ts';
import type { RawNews, RawQuote } from './parse.ts';
import { parseCnbc, parseHtmlLinks, parseMysteelCards, parseMysteelCnAlumina, parseRss, parseSinaDaily, parseTradingView } from './parse.ts';

const UA = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
};

export type Method = 'html_links' | 'rss' | 'google_news' | 'cnbc_json' | 'tradingview_json' | 'mysteel_cards' | 'cn_mysteel_alumina' | 'cn_sina_daily';

export interface SourceCfg {
  id: string;
  name: string;
  method: Method;
  url?: string | string[];
  q?: string | string[]; // google_news queries
  href?: string; // html_links: substring/regex an article href must contain
  prio?: { aluminium?: number; alumina?: number };
  strict?: boolean;
  interval_seconds?: number;
  enabled?: boolean;
  tz_hours?: number;
  src_filter?: string; // google_news: keep only items whose <source> matches (e.g. "S&P Global")
  fallback?: Omit<SourceCfg, 'id' | 'name' | 'prio' | 'fallback'>;
  list_urls?: string[]; // cn_sina_daily: pages to discover daily-report links on
  article_urls?: string[]; // cn_sina_daily: explicit article urls
  link_match?: string; // cn_sina_daily: href regex for discovered articles
  title_match?: string; // cn_sina_daily: anchor-text regex for discovered articles
}

export interface SourceState { state: 'ok' | 'err' | 'idle' | 'fallback' | 'empty'; msg: string; last: string | null; items: number; quotes: number; method: string }

const gnUrl = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
const list = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

export class NewsFeedsAdapter extends Adapter {
  name = 'newsfeeds';
  src = 'NEWS';
  readonly perSource = new Map<string, SourceState>();
  private next = new Map<string, number>();

  sources(): SourceCfg[] {
    return ((this.cfg.sources as SourceCfg[]) || []).filter((s) => s && s.id && s.enabled !== false);
  }

  sourceStatus(): Record<string, SourceState> {
    return Object.fromEntries(this.perSource.entries());
  }

  private async get(url: string): Promise<string> {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25000), redirect: 'follow' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  }

  /** run one method; returns parsed items/quotes (no publishing) */
  async fetchMethod(s: Omit<SourceCfg, 'fallback'>, nowMs: number): Promise<{ news: RawNews[]; quotes: RawQuote[] }> {
    const news: RawNews[] = [];
    const quotes: RawQuote[] = [];
    const tz = s.tz_hours ?? 0;
    switch (s.method) {
      case 'html_links':
        for (const u of list(s.url)) news.push(...parseHtmlLinks(await this.get(u), u, s.href || '/', s.name, nowMs, tz));
        break;
      case 'rss':
        for (const u of list(s.url)) news.push(...parseRss(await this.get(u), s.name));
        break;
      case 'google_news':
        for (const q of list(s.q)) {
          let items = parseRss(await this.get(gnUrl(q)), s.name, true);
          if (s.src_filter) { const re = new RegExp(s.src_filter, 'i'); items = items.filter((x) => re.test(x.src)); }
          news.push(...items.map((x) => ({ ...x, src: `${s.name} (via Google News: ${x.src})` })));
        }
        break;
      case 'cnbc_json':
        for (const u of list(s.url)) news.push(...parseCnbc(JSON.parse(await this.get(u))));
        break;
      case 'tradingview_json':
        for (const u of list(s.url)) news.push(...parseTradingView(JSON.parse(await this.get(u))));
        break;
      case 'mysteel_cards':
        for (const u of list(s.url)) news.push(...parseMysteelCards(await this.get(u), u, nowMs));
        break;
      case 'cn_mysteel_alumina':
        for (const u of list(s.url)) { const r = parseMysteelCnAlumina(await this.get(u), u, nowMs); news.push(...r.news); quotes.push(...r.quotes); }
        break;
      case 'cn_sina_daily': {
        const urls = new Set(list(s.article_urls));
        const lm = new RegExp(s.link_match || 'sina\\.(cn|com\\.cn)/.*article', 'i');
        const tm = new RegExp(s.title_match || '铝日报|氧化铝', 'i');
        for (const lu of list(s.list_urls)) {
          try {
            const html = await this.get(lu);
            for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
              const t = m[2].replace(/<[^>]+>/g, '');
              if (lm.test(m[1]) && tm.test(t)) urls.add(new URL(m[1], lu).toString());
            }
          } catch { /* discovery page optional */ }
        }
        for (const u of [...urls].slice(0, 6)) { const r = parseSinaDaily(await this.get(u), u, nowMs); news.push(...r.news); quotes.push(...r.quotes); }
        break;
      }
    }
    return { news, quotes };
  }

  async pullSource(s: SourceCfg): Promise<SourceState> {
    const nowMs = Date.now();
    let res: { news: RawNews[]; quotes: RawQuote[] } | null = null;
    let method: string = s.method;
    let err = '';
    try {
      res = await this.fetchMethod(s, nowMs);
      if (!res.news.length && !res.quotes.length) err = 'no items parsed (page layout or JavaScript-only)';
    } catch (e) { err = e instanceof Error ? e.message : String(e); }
    if ((err || !res) && s.fallback) {
      try {
        res = await this.fetchMethod({ ...s, ...s.fallback }, nowMs);
        method = `${s.method}→${s.fallback.method}`;
        err = res.news.length ? '' : `${err}; fallback empty`;
      } catch (e) { err = `${err}; fallback: ${e instanceof Error ? e.message : String(e)}`; }
    }
    const st: SourceState = { state: err ? (res && (res.news.length || res.quotes.length) ? 'fallback' : 'err') : method.includes('→') ? 'fallback' : 'ok', msg: err, last: new Date().toISOString(), items: 0, quotes: 0, method };
    if (res) {
      const nowIso = new Date(nowMs).toISOString();
      await this.hub.publishNews(res.news.map((n) => ({ ...n, t: n.t ?? nowIso, dateKnown: n.t !== null, srcId: s.id })));
      st.items = res.news.length;
      for (const q of res.quotes) {
        if (!(q.id in this.hub.instruments)) continue;
        const r = await this.emit({ id: q.id, v: q.v, ts: q.ts, src: q.src, low: q.low, high: q.high, cad: 'd', note: q.note });
        if (r.ok) st.quotes++;
      }
      if (!st.items && !st.quotes && !err) st.state = 'empty';
    }
    this.perSource.set(s.id, st);
    return st;
  }

  async run(): Promise<void> {
    const srcs = this.sources();
    if (!srcs.length) { this.state = 'off'; this.msg = 'no sources configured'; return; }
    const defEvery = Math.max(900, Number(this.cfg.default_interval_seconds ?? 1800));
    while (!this.stopFlag) {
      const now = utcnow();
      for (const s of this.sources()) {
        if (this.stopFlag) break;
        if ((this.next.get(s.id) ?? 0) > now) continue;
        this.next.set(s.id, now + Math.max(900, Number(s.interval_seconds ?? defEvery)));
        await this.pullSource(s);
        await new Promise((r) => setTimeout(r, 1500)); // be polite between sites
      }
      const st = [...this.perSource.values()];
      const ok = st.filter((x) => x.state === 'ok' || x.state === 'fallback').length;
      const items = st.reduce((a, b) => a + b.items, 0);
      if (ok) this.ok(`${ok}/${st.length} sources · ${items} items`); else this.err(`0/${st.length} sources ok`);
      this.count = items;
      await new Promise((r) => setTimeout(r, 30000));
    }
  }
}
