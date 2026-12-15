// Plain-language Persian report for non-specialists (default output of /api/analysis/report).
// Rules: short sentences, no jargon without explanation, every decision-relevant number with its date, options instead
// of instructions. All data numbers are printed with Latin digits and are checked by validateReport against the evidence
// pack (state + derived.simple); fixed explanatory numbers in the prose use Persian digits and are not data.

import type { AnalysisState } from './engine.ts';
import type { DigestItem } from '../news/classify.ts';
import { buildEvidence, fmt, type EvidencePack } from './report.ts';

/** evidence pack + the derived numbers of the simple report (both are checked by the validator) */
export function buildSimpleEvidence(s: AnalysisState, cfg: Record<string, unknown> = {}): EvidencePack & { derived: { simple: Record<string, number | null> } } {
  const p = buildEvidence(s, cfg) as EvidencePack & { derived: { simple: Record<string, number | null> } };
  p.derived.simple = simpleFacts(s);
  return p;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faNum = (n: number) => String(n).replace(/\d/g, (d) => FA_DIGITS[+d]);
const d10 = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : '—');

/** every number the simple report prints that is not already a raw field of the state */
export function simpleFacts(s: AnalysisState): Record<string, number | null> {
  const sell = s.trader.sellRef;
  const f = (id: string, h: number) => s.forecasts.find((x) => x.id === id && x.h === h);
  const pct = (a?: number, b?: number) => (typeof a === 'number' && typeof b === 'number' && b ? (a / b - 1) * 100 : null);
  const s21 = f(sell, 21);
  const buyId = s.forecasts.some((x) => x.id === s.trader.buyRef) ? s.trader.buyRef : 'SHFE_AO';
  const b21 = f(buyId, 21);
  const tm1 = s.traderForecast.find((x) => x.h === 21)?.margin;
  return {
    sellPct10: pct(s21?.p10, s21?.spot), sellPct50: pct(s21?.p50, s21?.spot), sellPct90: pct(s21?.p90, s21?.spot),
    buyPct10: pct(b21?.p10, b21?.spot), buyPct50: pct(b21?.p50, b21?.spot), buyPct90: pct(b21?.p90, b21?.spot),
    marginRange: tm1 ? tm1.p90 - tm1.p10 : null,
    aoAbs1pct: s.trader.greeks ? Math.abs(s.trader.greeks.ao1pct) : null,
    newsAl: s.news.aluminium.length, newsAo: s.news.alumina.length,
    newsUpAl: s.news.aluminium.filter((x) => x.direction === 'up').length, newsDownAl: s.news.aluminium.filter((x) => x.direction === 'down').length,
    newsUpAo: s.news.alumina.filter((x) => x.direction === 'up').length, newsDownAo: s.news.alumina.filter((x) => x.direction === 'down').length,
  };
}

const DIR_ICON: Record<DigestItem['direction'], string> = { up: '🔺', down: '🔻', mixed: '↕️', unclear: '▫️' };

const REGION_FA: Record<string, string> = {
  GX: 'گوانگشی', SD: 'شاندونگ', SX: 'شانشی', HN: 'هنان', GZ: 'گوئیژو', NM: 'مغولستان داخلی', XJ: 'سینکیانگ', CQ: 'چونگچینگ', YN: 'یوننان',
  SW: 'جنوبغربی', FCG: 'بندر فانگچنگ', QD: 'بندر چینگدائو', LYG: 'بندر لیانیونگانگ', BYQ: 'بندر بایوچوان',
};

function plainReason(r: string): string | null {
  if (/شکست ساختاری|جهش نوسان/.test(r)) return 'بازار این روزها پرنوسانتر از حالت عادی است؛ در چنین دورههایی پیشبینی سختتر میشود.';
  if (/گام تصادفی بهتر نبوده/.test(r)) return 'در گذشته، این مدل از فرضِ ساده «قیمت تغییر نمیکند» بهتر نبوده است. پس به «محدودهٔ قیمت» بیشتر از «عدد وسط» تکیه کنید.';
  if (/تاریخچهٔ کوتاه/.test(r)) return 'سابقهٔ دادهٔ ذخیرهشده کمتر از دو سال است.';
  if (/فقط یک لایه/.test(r)) return 'برای این قیمت فقط یک روش پیشبینی در دسترس بود و امکان مقایسهٔ روشها نبود.';
  if (/کیفیت دادهٔ ورودی/.test(r)) return 'بخشی از دادهها تأخیری یا قدیمی است.';
  if (/واگرایی بین لایه/.test(r)) return 'روشهای مختلف پیشبینی با هم اختلاف دارند.';
  if (/تغییر رژیم/.test(r)) return 'وضعیت بازار بهتازگی عوض شده است.';
  return null;
}

function watchLine(id: string, op: string, x: number): string | null {
  const v = fmt(x, Math.abs(x) >= 100 ? 0 : 1);
  if (/^LME_CASH$|^LME_3M$/.test(id)) return op === 'xb' || op === '<'
    ? `اگر قیمت ${id === 'LME_CASH' ? 'نقدی' : 'سهماهه'} LME به **زیر ${v} دلار** برسد ← افت قیمت جدیتر از حد معمول شده؛ وقت بازبینی پوشش ریسک فروش است.`
    : `اگر قیمت ${id === 'LME_CASH' ? 'نقدی' : 'سهماهه'} LME به **بالای ${v} دلار** برسد ← رشد قیمت فراتر از حد معمول؛ فرضهای فروش را بازبینی کنید.`;
  if (id === 'X_C3') return `اگر اختلاف «قیمت فوری» و «قیمت سهماهه» LME به **کمتر از ${v} دلار** برسد ← کمیابی فلز در لندن تمام شده و قیمت فوری احتمالاً پایین میآید.`;
  if (/IMP_ARB/.test(id)) return op === 'xa' ? 'اگر خرید آلومینیوم از خارج برای چین دوباره سودآور شود ← تقاضای چین از قیمت جهانی حمایت میکند.' : 'اگر خرید آلومینیوم از خارج برای چین زیانده شود ← حمایت چین از قیمت جهانی کم میشود.';
  if (id === 'TRADER_GROSS') return 'اگر قیمت فروش آلومینیوم از هزینهٔ آلومینای لازم برای تولید آن کمتر شود ← معاملهٔ جدید را تا بازبینی متوقف کنید.';
  if (id === 'X_CWR') return `اگر سهم فلزِ «در حال خروج از انبارهای LME» از ${v}٪ بیشتر شود ← کمیابی در لندن ممکن است شدیدتر شود.`;
  return null;
}

export function renderSimple(pack: { state: AnalysisState; derived: { simple?: Record<string, number | null> } }): string {
  const s = pack.state;
  const F = pack.derived.simple || simpleFacts(s);
  const L: string[] = [];
  const P = (...x: string[]) => L.push(...x);
  const t = s.trader;
  const sell = t.sellRef;
  const B = (id: string) => s.base[id]?.value ?? null;
  const fc = (id: string, h: number) => s.forecasts.find((x) => x.id === id && x.h === h);
  const reg = (seg: string) => s.regimes.find((r) => r.segment === seg)?.label ?? 'نامعین';
  const c3 = s.signals.find((x) => x.id === 'X_C3')?.value;
  const sv = B(sell);
  const s21 = fc(sell, 21);
  const buyId = s.forecasts.some((x) => x.id === t.buyRef) ? t.buyRef : 'SHFE_AO';
  const b21 = fc(buyId, 21);
  const bv = B(buyId);
  const conf = s21?.confidence;
  const lme = reg('ساختار LME');
  const ao = reg('آلومینای چین');
  const arb = reg('آربیتراژ واردات چین');

  P('# گزارش ساده: بازار آلومینیوم و آلومینا', '',
    `> به‌روزرسانی: ${d10(s.asOf)} · این گزارش برای تصمیم‌گیری سریع نوشته شده است. «تحلیل» است، نه «دستور خرید و فروش». نسخهٔ تخصصی: \`/api/analysis/report?style=pro\``, '');

  // 1 ------------------------------------------------------------ at a glance
  const sellLight = s.votes.net < -0.15 ? '🟠 احتمال افت قیمت بیشتر است' : s.votes.net > 0.15 ? '🟢 احتمال رشد قیمت بیشتر است' : '⚪ جهت روشنی ندارد';
  const buyLight = ao === 'مازاد' ? '🟢 به نفع خریدار (آلومینا فراوان است)' : ao === 'کمبود' ? '🔴 به ضرر خریدار (آلومینا کمیاب است)' : ao === 'تعادل' ? '⚪ متعادل (نه کمیاب، نه فراوان)' : '⚪ نامعلوم';
  const marginLight = !t.ok ? '⚪ قابل محاسبه نیست' : (t.grossSpread ?? 0) > 0 ? '🟢 مثبت (اما هزینه‌های جانبی هنوز کم نشده‌اند)' : '🔴 منفی';
  P('## ۱. خلاصه در یک نگاه', '', '| موضوع | وضعیت |', '|---|---|',
    `| بازار فروش شما (آلومینیوم در لندن، LME) — یک ماه آینده | ${sellLight} |`,
    `| بازار خرید شما (آلومینا در چین) | ${buyLight} |`,
    `| فاصلهٔ قیمت فروش و هزینهٔ آلومینا | ${marginLight} |`,
    `| چقدر می‌توان به این پیش‌بینی اعتماد کرد؟ | ${conf ? `${conf.level === 'بالا' ? '🟢' : conf.level === 'متوسط' ? '🟡' : '🔴'} ${conf.level}` : '—'} |`, '');
  if (s.votes.conflict) P('> ⚠️ نشانه‌ها با هم یکی نیستند: بعضی می‌گویند قیمت بالا می‌رود و بعضی می‌گویند پایین. برای همین تصمیم‌های بزرگ و یک‌جا پرریسک‌ترند.', '');

  // 2 ------------------------------------------------------------ what's happening
  P('## ۲. الان چه خبر است؟ (به زبان ساده)', '');
  if (sv) P(`- **قیمت فروش شما:** قیمت نقدی آلومینیوم در لندن حدود **${fmt(sv.v, 0)} دلار برای هر تن** است (آخرین قیمت رسمی: ${d10(sv.ts)}).`);
  if (c3 && lme === 'تنگ') P(`- **لندن با کمبود فلز فوری روبه‌روست.** کسی که همین حالا آلومینیوم بخواهد، حدود **${fmt(c3.v, 0)} دلار** بیشتر از کسی می‌پردازد که سه ماه بعد تحویل بگیرد. این وضع معمولاً موقتی است؛ وقتی فلز بیشتری به انبارها برسد، این اختلاف کم می‌شود و قیمت فوری پایین می‌آید.`);
  else if (c3) P(`- اختلاف قیمت تحویل فوری و تحویل سه‌ماهه در لندن حدود **${fmt(c3.v, 0)} دلار** است؛ وضعیت عرضه «${lme}» است.`);
  if (bv) P(`- **قیمت خرید شما (آلومینا):** در بورس شانگهای حدود **${fmt(bv.v, 0)} ${bv.unit.includes('CNY') ? 'یوان' : 'دلار'} برای هر تن** است (${d10(bv.ts)}). وضعیت عرضهٔ آلومینا در چین: «${ao}».`);
  if (arb === 'پنجره بسته') P('- **چین الان آلومینیوم وارد نمی‌کند،** چون قیمت داخل چین از قیمت جهانی پایین‌تر است. یعنی فعلاً تقاضای وارداتی چین به کمک قیمت جهانی نمی‌آید.');
  const topAl = s.news.aluminium.slice(0, 40);
  if (topAl.length) {
    const topics: Record<string, number> = {};
    for (const n of topAl) if (n.topic !== 'سایر') topics[n.topic] = (topics[n.topic] || 0) + 1;
    const top = Object.entries(topics).sort((a, b) => b[1] - a[1])[0] ?? ['خبرهای عمومی بازار', 0];
    P(`- **خبرها:** بیشتر خبرهای مهم آلومینیوم در ${faNum(s.news.windowDays)} روز اخیر دربارهٔ «${top[0]}» بوده‌اند. از ${fmt(F.newsAl, 0)} خبر مرتبط، ${fmt(F.newsUpAl, 0)} خبر نشانهٔ افزایش قیمت و ${fmt(F.newsDownAl, 0)} خبر نشانهٔ کاهش قیمت داشته‌اند.`);
  }
  P('', '**معنی برای شما:** قیمت فروش فعلاً به‌خاطر کمبود موقت در لندن بالاست، اما بازار انتظار دارد این کمبود کم شود. هر چه قیمت فروش دیرتر قطعی شود، در معرض این افت احتمالی است.', '');

  // 3 ------------------------------------------------------------ forecast table
  P('## ۳. قیمت‌ها تا یک ماه دیگر احتمالاً کجا هستند؟', '',
    '| قیمت | امروز | اگر بازار بد پیش برود | محتمل‌ترین | اگر بازار خوب پیش برود | احتمال بالاتر بودن از امروز |', '|---|---:|---:|---:|---:|---:|');
  const row = (label: string, x: typeof s21, unit: string) => {
    if (!x) return;
    const d = x.spot < 20 ? 3 : 0;
    P(`| ${label} (${unit}) | ${fmt(x.spot, d)} | ${fmt(x.p10, d)} | ${fmt(x.p50, d)} | ${fmt(x.p90, d)} | ${fmt(x.probUp * 100, 0)}٪ |`);
  };
  row(`آلومینیوم نقدی لندن ${sell}`, s21, 'دلار/تن');
  row('آلومینیوم سه‌ماهه لندن LME_3M', fc('LME_3M', 21), 'دلار/تن');
  row(`آلومینا ${buyId}`, b21, buyId.startsWith('SHFE') || buyId.startsWith('SMM') ? 'یوان/تن' : 'دلار/تن');
  row('دلار به یوان USDCNY', fc('USDCNY', 21), 'یوان');
  P('', `> «بد» و «خوب» یعنی: به احتمال حدود ۸۰٪، قیمت یک ماه دیگر بین این دو عدد خواهد بود. ${typeof F.sellPct10 === 'number' ? `برای قیمت فروش شما این یعنی از حدود ${fmt(F.sellPct10, 0)}٪ تا ${fmt(F.sellPct90, 0)}٪ تغییر نسبت به امروز.` : ''}`, '');
  P('**معنی برای شما:** محدودهٔ بالا را برای برنامه‌ریزی بودجه و قیمت قرارداد به کار ببرید، نه فقط عدد وسط را.', '');

  // 4 ------------------------------------------------------------ margin
  P('## ۴. سود شما از هر تن', '');
  if (!t.ok) P('هنوز قابل محاسبه نیست: ' + t.missing.map((m) => m.id).join('، '), '');
  else {
    P(`- با فرضهای فعلی، **قیمت فروش هر تن آلومینیوم منهای هزینهٔ آلومینای لازم برای ساخت آن** حدود **${fmt(t.grossSpread, 0)} دلار** است.`,
      `- ⚠️ این عدد هنوز **${['tolling', 'logistics', 'finance', 'hedge'].filter((k) => t.costs[k] === null).map((k) => ({ tolling: 'کارمزد تبدیل', logistics: 'حمل و لجستیک', finance: 'هزینهٔ بهره', hedge: 'هزینهٔ پوشش ریسک' } as Record<string, string>)[k]).join('، ') || 'هیچ هزینه‌ای'}** را کم نکرده است؛ پس سود واقعی کمتر است.`);
    if (t.buyModel?.mode === 'proxy') P('- ⚠️ قیمت خرید واقعی شما (FOB چین) هنوز وارد سامانه نشده؛ به‌جای آن از قیمت بورس شانگهای استفاده شد.');
    if (t.greeks) P(`- **چه چیزی سود شما را تکان می‌دهد؟** هر **۱٪** تغییر قیمت لندن حدود **${fmt(t.greeks.lme1pct, 0)} دلار** و هر **۱٪** تغییر قیمت آلومینا حدود **${fmt(F.aoAbs1pct, 0)} دلار** روی سود هر تن اثر دارد. یعنی **ریسک اصلی شما سمت فروش (قیمت لندن) است.**`);
    const m1 = s.traderForecast.find((x) => x.h === 21)?.margin;
    if (m1) P(`- تا یک ماه دیگر این عدد به احتمال حدود ۸۰٪ بین **${fmt(m1.p10, 0)}** و **${fmt(m1.p90, 0)} دلار** خواهد بود (محتمل‌ترین: ${fmt(m1.p50, 0)}).`);
    P('');
  }

  // 5 ------------------------------------------------------------ options
  P('## ۵. چه گزینه‌هایی دارید؟ (انتخاب با شماست)', '', '| گزینه | خوبی | بدی |', '|---|---|---|',
    '| **قیمت فروش را زودتر قطعی کنید** (فروش آتی یا پوشش در LME) | از افت احتمالی قیمت در امان می‌مانید | اگر قیمت بالا برود، از سود اضافه جا می‌مانید؛ در وضعیت فعلی فروش آتی سه‌ماهه ارزان‌تر از قیمت فوری است |',
    '| **صبر کنید** | اگر کمبود لندن ادامه پیدا کند، قیمت بهتری می‌گیرید | اگر کمبود تمام شود، قیمت فوری ممکن است سریع پایین بیاید |',
    '| **پله‌پله عمل کنید** (هر بار بخشی از محموله) | ریسک «زمان اشتباه» نصف می‌شود | نه بهترین قیمت را می‌گیرید نه بدترین را |',
    `| **خرید آلومینا** | ${ao === 'مازاد' || ao === 'تعادل' ? 'آلومینا کمیاب نیست؛ عجله‌ای برای خرید یک‌جا نیست' : 'خرید زودتر هزینهٔ آینده را ثابت می‌کند'} | ${ao === 'کمبود' ? 'قیمت ممکن است باز هم بالا برود' : 'اگر قیمت آلومینا افت کند، خرید زودهنگام گران‌تر تمام می‌شود'} |`, '',
    '**معنی برای شما:** چون اعتماد پیش‌بینی «' + (conf?.level ?? '—') + '» است، گزینه‌هایی که ریسک را تقسیم می‌کنند (پله‌پله، پوشش بخشی از محموله) از تصمیم‌های یک‌جا امن‌ترند.', '');

  // 6 ------------------------------------------------------------ watch list
  P('## ۶. هشدارهای مهم (سامانه خودکار خبر می‌دهد)', '');
  const seen = new Set<string>();
  const curOf = (id: string) => s.base[id]?.value?.v ?? s.signals.find((x) => x.id === id)?.value?.v;
  for (const r of s.rules) {
    const cur = curOf(r.id);
    // re-entry conditions (e.g. "back above −1σ" while the price is still above it) are not warnings for today
    if (typeof cur === 'number' && ((r.op === 'xa' && r.x < cur) || (r.op === 'xb' && r.x > cur))) continue;
    const line = watchLine(r.id, r.op, r.x);
    const k = `${r.id}|${r.op}`;
    if (!line || seen.has(k)) continue;
    seen.add(k);
    P(`- ${line}`);
    if (seen.size >= 6) break;
  }
  P('');

  // 7/8 -------------------------------------------------------- ranked news
  const newsBlock = (title: string, items: DigestItem[]) => {
    P(`## ${title}`, '');
    if (!items.length) { P('در این بازه خبر مرتبطی پیدا نشد.', ''); return; }
    items.slice(0, 10).forEach((n, i) => {
      const ttl = n.url ? `[«${n.title.replace(/[«»[\]]/g, '')}»](${n.url})` : `«${n.title.replace(/[«»]/g, '')}»`;
      P(`${faNum(i + 1)}. ${DIR_ICON[n.direction]} **${n.gist}**  `, `   ${ttl} — ${n.srcName ?? n.src}${n.alsoIn.length ? ` (و ${faNum(n.alsoIn.length)} منبع دیگر)` : ''} · ${d10(n.t)}${n.dateKnown ? '' : ' (تاریخ دقیق نامعلوم)'}`);
    });
    P('', '> ترتیب = اهمیت منبع (طبق اولویت شما) × ارتباط خبر × تازگی. 🔺 فشار افزایشی · 🔻 فشار کاهشی · ↕️ متضاد · ▫️ نامشخص. برداشت جهت از تیتر است و قطعی نیست.', '');
  };
  newsBlock('۷. مهم‌ترین خبرهای آلومینیوم', s.news.aluminium);
  newsBlock('۸. مهم‌ترین خبرهای آلومینا', s.news.alumina);

  // 9 ------------------------------------------------------------ China ex-works prices
  const cn = Object.entries(s.base).filter(([id, b]) => b.value && /^(SMM_AO_|AO_DEAL_|MYS_)/.test(id)).map(([id, b]) => ({ id, v: b.value! }));
  P('## ۹. بازار داخلی چین: قیمتهای روز و گزارشهای روزانه', '');
  const cnNews = [...s.news.alumina, ...s.news.aluminium].filter((n) => n.srcId === 'mysteel_cn' || n.srcId === 'sina_daily');
  const seenCn = new Set<string>();
  const cnTop = cnNews.filter((n) => !seenCn.has(n.title) && seenCn.add(n.title)).sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, 6);
  if (cnTop.length) {
    P('**خبرهای کوتاه و گزارشهای روزانهٔ چینی (ترجمهٔ خلاصه):**', '');
    for (const n of cnTop) P(`- ${DIR_ICON[n.direction]} ${n.gist} — ${n.srcName ?? n.src} · ${d10(n.t)}`);
    P('');
  }
  if (!cn.length) P('دادهٔ روزانهٔ Mysteel یا گزارش روزانهٔ کارگزار هنوز دریافت نشده است.', '');
  else {
    P('| منطقه / شاخص | قیمت | تاریخ | منبع |', '|---|---:|---|---|');
    for (const { id, v } of cn.sort((a, b) => a.id.localeCompare(b.id))) {
      const code = id.replace(/^(SMM_AO_|AO_DEAL_)/, '');
      const label = id.startsWith('SMM_AO_') ? `${REGION_FA[code] ?? code} (ارزیابی SMM)` : id.startsWith('AO_DEAL_') ? `${REGION_FA[code] ?? code} (معاملهٔ واقعی)` : id === 'MYS_AO_IDX' ? 'شاخص آلومینای Mysteel' : id === 'MYS_AL_IDX' ? 'شاخص آلومینیوم Mysteel' : id === 'MYS_BAUX_IDX' ? 'شاخص بوکسیت Mysteel' : id;
      P(`| ${label} | ${fmt(v.v, 0)} یوان/تن | ${d10(v.ts)} | ${v.src} |`);
    }
    P('', '> قیمت «درب کارخانه» یعنی بدون حمل. این گزارش‌ها معمولاً مربوط به روز کاری قبل است. داده‌های SMM و Mysteel دارای حق انتشارند و فقط برای استفادهٔ داخلی شما هستند.', '');
  }

  // 10 ----------------------------------------------------------- reliability
  P('## ۱۰. این گزارش چقدر قابل اعتماد است؟', '');
  const reasons = [...new Set((conf?.reasons || []).map(plainReason).filter(Boolean) as string[])];
  P(`- سطح اعتماد پیش‌بینی یک‌ماهه: **${conf?.level ?? '—'}**.`, ...reasons.map((r) => `- ${r}`));
  const gaps = s.dataHealth.filter((d) => ['SMM_AO', 'WA_FOB', 'AUS_FRT', 'AO_FOB_CN', 'LME_15M', 'LME_DEC27'].includes(d.id) && !['LIVE', 'EOD', 'LAST'].includes(d.fresh)).map((d) => d.id);
  if (gaps.length) P(`- بعضی داده‌های مهم هنوز به‌طور خودکار نمی‌رسند (${gaps.join('، ')}). با وارد کردن آن‌ها در پوشهٔ drop/ دقت بالاتر می‌رود.`);
  P('- خبرها از منابع عمومی گرفته شده‌اند و نتیجه‌گیری از آن‌ها نیاز به تأیید دارد.', '');

  // 11 ----------------------------------------------------------- glossary
  P('## ۱۱. واژه‌نامهٔ کوتاه', '',
    '- **LME:** بورس فلزات لندن؛ مرجع قیمت فروش جهانی آلومینیوم.',
    '- **قیمت نقدی و سه‌ماهه:** قیمت تحویل فوری و قیمت تحویل سه ماه بعد.',
    '- **بکوارِیشن:** وقتی قیمت فوری از قیمت آینده گران‌تر است؛ نشانهٔ کمبود موقت.',
    '- **SHFE:** بورس آتی شانگهای؛ مرجع قیمت آلومینا و آلومینیوم در چین.',
    '- **FOB:** قیمت تحویل روی کشتی در بندر مبدأ، بدون حمل دریایی.',
    '- **پوشش ریسک (هِج):** قطعی کردن قیمت از قبل با قرارداد آتی تا افت یا رشد قیمت به شما ضربه نزند.',
    '- **آلومینا:** پودر سفیدی که از بوکسیت ساخته می‌شود؛ برای هر تن آلومینیوم حدود دو تن آلومینا لازم است.', '');
  return L.join('\n');
}
