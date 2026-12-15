// News parsers, relevance filter (aluminium vs alumina), ranking by the user's source order, de-duplication,
// Chinese daily price extraction, and the plain-language report validator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCnbc, parseHtmlLinks, parseLooseDate, parseMysteelCards, parseMysteelCnAlumina, parseRss, parseSinaDaily, parseTradingView } from '../../src/news/parse.ts';
import { digest, relevance, srcIdFromPublisher } from '../../src/news/classify.ts';

const NOW = Date.parse('2026-12-14T20:00:00Z');
const SRC = [
  { id: 'smm', name: 'SMM', prio: { aluminium: 1, alumina: 1 } },
  { id: 'alcircle', name: 'ALCircle', prio: { aluminium: 2, alumina: 3 } },
  { id: 'cnbc', name: 'CNBC', prio: { aluminium: 7 }, strict: true },
];

test('dates: English, Chinese, relative, month-day without year', () => {
  assert.equal(parseLooseDate('14th December, 2026', NOW)?.slice(0, 10), '2026-12-14');
  assert.equal(parseLooseDate('Dec 11, 2026', NOW)?.slice(0, 10), '2026-12-11');
  assert.equal(parseLooseDate('Dec 14, 2026 09:50', NOW, 8), '2026-12-14T01:50:00.000Z');
  assert.equal(parseLooseDate('2026-12-11 17:03', NOW, 8), '2026-12-11T09:03:00.000Z');
  assert.equal(parseLooseDate('35 minutes ago', NOW), new Date(NOW - 35 * 60e3).toISOString());
  assert.equal(parseLooseDate('12.08 10:24', NOW, 8)?.slice(0, 10), '2026-12-08');
  assert.equal(parseLooseDate('[12-11]', NOW)?.slice(0, 10), '2026-12-11');
});

test('html listing: anchors matching the article pattern, date after the anchor', () => {
  const html = `<ul><li><a href="/news/nalco-to-commercialise-alumina-waste">NALCO to commercialise alumina waste products</a><span>14th December, 2026</span></li>
    <li><a href="/about">About us page link text here</a></li><li><a href="/news/x">Hi</a></li></ul>`;
  const r = parseHtmlLinks(html, 'https://aluminiumtoday.com/news', '/news/[a-z0-9-]{8,}', 'Aluminium Today', NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].url, 'https://aluminiumtoday.com/news/nalco-to-commercialise-alumina-waste');
  assert.equal(r[0].t?.slice(0, 10), '2026-12-14');
});

test('RSS, Google News, CNBC and TradingView payloads', () => {
  const rss = `<rss><channel><item><title><![CDATA[LME cuts aluminium lending premiums - London South East]]></title><link>https://x/1</link><pubDate>Mon, 14 Dec 2026 17:09:06 GMT</pubDate><source url="https://lse">London South East</source></item></channel></rss>`;
  const g = parseRss(rss, 'GN', true);
  assert.equal(g[0].title, 'LME cuts aluminium lending premiums');
  assert.equal(g[0].src, 'London South East');
  const c = parseCnbc({ results: [{ 'cn:title': 'The great aluminum squeeze', url: 'https://cnbc/a', datePublished: '2026-11-26T14:09:10+0000' }] });
  assert.equal(c[0].t, '2026-11-26T14:09:10.000Z');
  const tv = parseTradingView({ items: [{ title: 'LME cuts aluminium lending premiums', storyPath: '/news/abc/', published: 1797276763, source: 'Reuters' }] });
  assert.equal(tv[0].url, 'https://www.tradingview.com/news/abc/');
  assert.equal(tv[0].src, 'TradingView · Reuters');
});

test('Mysteel Global cards (title attribute + CST time)', () => {
  const html = `<div title="China aluminium ingot stocks fall again" class="m-title text-truncate">x</div><p class="mt-2 mb-3 m-line-2">Social inventories of primary aluminium ingot fell 10,000 t on the week.</p><span class="home-card-time">Dec 14, 2026 09:45</span>`;
  const r = parseMysteelCards(html, 'https://www.mysteel.net/top-news/all/', NOW);
  assert.equal(r[0].title, 'China aluminium ingot stocks fall again');
  assert.equal(r[0].t, '2026-12-14T01:45:00.000Z');
});

test('relevance: alumina vs aluminium; bauxite only with an alumina link; strict sources need the word in the title', () => {
  assert.equal(relevance({ title: 'NALCO plans 38% alumina output growth' }, 'alumina'), 1);
  assert.equal(relevance({ title: 'Guinea bauxite exports jump' }, 'alumina'), 0);
  assert.ok(relevance({ title: 'Guinea bauxite levy to lift alumina refiner costs' }, 'alumina') > 0);
  assert.equal(relevance({ title: '氧化铝价格下滑' }, 'aluminium'), 0, '氧化铝 (alumina) is not 铝价 (aluminium price)');
  assert.equal(relevance({ title: "Here are Monday's biggest analyst calls", summary: 'aluminum aluminium' }, 'aluminium', true), 0);
  assert.equal(srcIdFromPublisher('Shanghai Metals Market'), 'smm');
  assert.equal(srcIdFromPublisher('AL Circle'), 'alcircle');
});

test('digest: ranking follows the user source order, duplicates merged, old items dropped', () => {
  const t = new Date(NOW - 3600e3).toISOString();
  const items = [
    { t, title: 'LME aluminium stocks fall to lowest since 1990', src: 'CNBC', url: 'c', srcId: 'cnbc' },
    { t, title: 'LME aluminium stocks fall to the lowest since 1990', src: 'SMM', url: 's', srcId: 'smm' },
    { t, title: 'Aluminium premiums slide in Rotterdam', src: 'ALCircle', url: 'a', srcId: 'alcircle' },
    { t: new Date(NOW - 40 * 864e5).toISOString(), title: 'Old aluminium story from last month', src: 'SMM', url: 'o', srcId: 'smm' },
  ];
  const d = digest(items, SRC, 'aluminium', NOW);
  assert.equal(d.length, 2);
  assert.equal(d[0].srcId, 'smm');
  assert.deepEqual(d[0].alsoIn, ['CNBC']);
  assert.equal(d[1].direction, 'down');
  assert.equal(digest(items, SRC, 'alumina', NOW).length, 0);
});

test('Mysteel 中文: price index, regional ex-works deal, WA FOB deal', () => {
  const txt = `氧化铝价格快讯
  2026-12-11 14:54
  据Mysteel调研了解，今日广西港口区域成交1.8万吨现货氧化铝，成交价格为2550-2560元/吨（出厂价），氧化铝厂出贸易商。
  2026-12-09 17:58
  据Mysteel了解，2026年12月9日海外市场氧化铝以西澳FOB405美元/吨的价格成交3万吨，2027年1月船期。
氧化铝价格指数
类型 | 指数 | 涨跌 | 日期
电解铝 | 20229 | -661 | 12-11
氧化铝 | 2639 | 0 | 12-11`;
  const r = parseMysteelCnAlumina(txt, 'https://m.mysteel.com/zta/yanghualvjiage/', NOW);
  const q = Object.fromEntries(r.quotes.map((x) => [x.id, x]));
  assert.equal(q.AO_DEAL_GX.v, 2555);
  assert.equal(q.AO_DEAL_GX.low, 2550);
  assert.equal(q.WA_FOB.v, 405);
  assert.equal(q.MYS_AO_IDX.v, 2639);
  assert.equal(q.MYS_AL_IDX.v, 20229);
  assert.equal(q.MYS_AO_IDX.ts, '2026-12-11');
  const deal = r.news.find((n) => (n.facts as { deal?: unknown })?.deal);
  assert.deepEqual((deal!.facts as { deal: { kt: number } }).deal.kt, 18);
});

test('Sina 华泰期货 daily: SMM provincial alumina, spot, social stocks, strategy signals', () => {
  const txt = `铝日报：国内社会库存见底 12月议息会议需重点关注
新闻眼 12.08 10:24
铝现货方面：SMM数据，华东A00铝价21960元/吨，较上一交易日变化-450元/吨，华东铝现货升贴水370元/吨，较上一交易日变化-90元/吨；中原A00铝价21860元/吨，现货升贴水较上一交易日变化-70元/吨至270元/吨。
库存方面，截止2026-12-07，SMM统计国内电解铝锭社会库存44.5万吨，较上一期变化1.0万吨。
氧化铝现货价格：2026-12-07SMM氧化铝山西价格录得2665元/吨，山东价格录得2635元/吨，广西价格录得2580元/吨，澳洲氧化铝FOB价格录得396美元/吨。
策略分析
电解铝：国内社会库存见底，前期高升水抑制下游买货积极性。
氧化铝：国内现货价格缓慢继续下滑，但盘面下跌后基差走强。供应过剩格局难改的情况下，预计氧化铝价格中心缓慢下滑，区间震荡逢高卖出保值。
风险`;
  const r = parseSinaDaily(txt, 'https://k.sina.cn/a', NOW);
  const q = Object.fromEntries(r.quotes.map((x) => [x.id, x]));
  assert.equal(q.SMM_AO_SX.v, 2665);
  assert.equal(q.SMM_AO_GX.v, 2580);
  assert.equal(q.WA_FOB.v, 396);
  assert.equal(q.CN_SPOT.v, 21960);
  assert.equal(q.CN_PREM.v, 270);
  assert.equal(q.CN_AL_SOCIAL.v, 445);
  assert.equal(q.SMM_AO_SX.ts, '2026-12-07');
  const sig = (r.news[0].facts as { aoSignals: string[] }).aoSignals;
  assert.ok(sig.includes('مازاد عرضه') && sig.includes('روند کاهشی قیمت'));
  assert.ok(!sig.includes('روند افزایشی قیمت'), 'basis strengthening (基差走强) is not a price rise');
});
