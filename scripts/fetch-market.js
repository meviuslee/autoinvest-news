'use strict';
// 모닝 브리프용 시장 숫자: 간밤 미국장(지수·섹터 ETF·금리·환율·원자재) + 어제 국내장(코스피·코스닥·수급).
// 숫자는 이 스크립트만 만든다(Claude는 여기 있는 숫자만 인용). → work/market.json
const fs = require('fs');
const L = require('./lib');
const UA = { 'User-Agent': 'Mozilla/5.0' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    catch (e) { if (i === 2) throw e; await sleep(2000 * (i + 1)); }
  }
}
const r2 = (x, n = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(n));

const INDEX = [['^GSPC', 'S&P 500'], ['^IXIC', '나스닥 종합'], ['^DJI', '다우존스'], ['^NDX', '나스닥100'], ['^RUT', '러셀2000'], ['^SOX', '필라델피아 반도체'], ['^VIX', 'VIX(변동성)'], ['ES=F', 'S&P500 선물'], ['NQ=F', '나스닥100 선물']];
const MACRO = [['^TNX', '미국채 10년 금리(%)', 'bp'], ['^FVX', '미국채 5년 금리(%)', 'bp'], ['^IRX', '미국채 3개월 금리(%)', 'bp'], ['DX-Y.NYB', '달러인덱스'], ['KRW=X', '원/달러'], ['JPY=X', '엔/달러'], ['CL=F', 'WTI 유가'], ['GC=F', '금'], ['HG=F', '구리'], ['BTC-USD', '비트코인']];
const ETF = [['XLK', '기술'], ['SMH', '반도체'], ['XLC', '통신'], ['XLY', '임의소비재'], ['XLP', '필수소비재'], ['XLE', '에너지'], ['XLF', '금융'], ['XLV', '헬스케어'], ['XLI', '산업재'], ['ITA', '방산'], ['XLB', '소재'], ['XLU', '유틸리티'], ['XLRE', '리츠'], ['IWM', '소형주'], ['IGV', '소프트웨어'], ['XBI', '바이오'], ['URA', '원자력'], ['TAN', '태양광'], ['LIT', '2차전지'], ['KRE', '지역은행']];

// 미국 개별 종목: 국내 업종과 이어지는 회사들
const US = [['NVDA', '엔비디아', '반도체·AI'], ['AVGO', '브로드컴', '반도체·AI'], ['AMD', 'AMD', '반도체·AI'], ['MU', '마이크론', '메모리'], ['SNDK', '샌디스크', '메모리'], ['TSM', 'TSMC', '파운드리'], ['INTC', '인텔', '반도체'], ['AMAT', '어플라이드머티리얼즈', '반도체 장비'], ['LRCX', '램리서치', '반도체 장비'], ['ASML', 'ASML', '반도체 장비'],
  ['AAPL', '애플', '스마트폰·부품'], ['MSFT', '마이크로소프트', '플랫폼'], ['GOOGL', '알파벳', '플랫폼'], ['META', '메타', '플랫폼'], ['AMZN', '아마존', '플랫폼'], ['ORCL', '오라클', 'AI 데이터센터'],
  ['TSLA', '테슬라', '전기차·2차전지'], ['GM', 'GM', '자동차'], ['ALB', '앨버말', '리튬·2차전지'], ['FSLR', '퍼스트솔라', '태양광'], ['GEV', 'GE버노바', '전력기기'], ['ETN', '이튼', '전력기기'], ['VST', '비스트라', '전력·원전'], ['CCJ', '카메코', '원전'], ['SMR', '뉴스케일', '원전 SMR'],
  ['LMT', '록히드마틴', '방산'], ['BA', '보잉', '항공'], ['DAL', '델타항공', '항공'], ['CAT', '캐터필러', '기계'], ['NUE', '뉴코', '철강'], ['XOM', '엑슨모빌', '정유'], ['DOW', '다우', '화학'], ['LLY', '일라이릴리', '바이오'], ['EL', '에스티로더', '화장품'], ['NFLX', '넷플릭스', '미디어'], ['JPM', 'JP모건', '은행'], ['COIN', '코인베이스', '가상자산']];
// 장이 끝난 뒤(시간외) 움직임: 마감 직후 나온 실적·발표는 여기에만 보인다. 마감 가격 대비 %
async function after(sym) {
  const r = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=5m&includePrePost=true`)).chart.result[0], end = r.meta.tradingPeriods?.regular?.at(-1)?.[0]?.end ?? r.meta.currentTradingPeriod.regular.end, c = r.indicators.quote[0].close;
  const pick = (f) => r.timestamp.map((t, i) => [t, c[i]]).filter((x) => x[1] > 0 && f(x[0])).at(-1)?.[1], a = pick((t) => t >= end), b = r.meta.regularMarketPrice;
  return { end, chg: a && b && Date.now() / 1000 > end ? r2((a / b - 1) * 100) : null };
}
// 한국 관련 밤사이 가격(미국·일본 거래)
const LINK = [['EWY', '한국 ETF(미국 상장)'], ['KORU', '한국 3배 ETF'], ['SKM', 'SK텔레콤 ADR'], ['KEP', '한국전력 ADR'], ['PKX', '포스코 ADR'], ['KB', 'KB금융 ADR'], ['SHG', '신한지주 ADR'], ['CPNG', '쿠팡'], ['NIY=F', '닛케이 선물(엔)'], ['FXI', '중국 대형주 ETF']];
// 미국 경제지표 일정(앞으로 사흘, 한국 시각)과 큰 회사 실적 발표
async function calendar(out) {
  const now = Date.now(), rows = await L.json('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
  out.calendar = rows.filter((x) => ['USD', 'CNY', 'JPY', 'EUR'].includes(x.country) && (/High|Medium/.test(x.impact) || (x.country === 'USD' && x.impact === 'Holiday'))).map((x) => ({ t: Date.parse(x.date), country: x.country, title: x.title, impact: x.impact, forecast: x.forecast || null, previous: x.previous || null }))
    .filter((x) => x.t > now - 14 * 3600e3 && x.t < now + 72 * 3600e3).map(({ t, ...x }) => ({ kst: L.kst(t).slice(0, 16).replace('T', ' '), ...x }));
}
async function earnings(out) {
  out.earnings = [];
  for (const k of [0, 1]) {
    const day = new Date(Date.now() - 5 * 3600e3 + k * 864e5).toISOString().slice(0, 10);
    const j = await L.json('https://api.nasdaq.com/api/calendar/earnings?date=' + day);
    for (const x of j.data?.rows || []) { const cap = +String(x.marketCap).replace(/[$,]/g, ''); if (cap >= 2e10) out.earnings.push({ date: day, sym: x.symbol, name: x.name, time: x.time, capUsdB: Math.round(cap / 1e9) }); }
  }
}

async function yahoo(sym, range = '2mo') {
  const j = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`);
  const r = j.chart.result[0], q = r.indicators.quote[0];
  const rows = r.timestamp.map((t, i) => ({ d: new Date((t + r.meta.gmtoffset) * 1000).toISOString().slice(0, 10), c: q.close[i], v: q.volume?.[i] })).filter((x) => x.c != null);
  return { rows, price: r.meta.regularMarketPrice };
}

(async () => {
  const out = { at: new Date().toISOString(), index: [], macro: [], etf: [], korea: {}, errors: [] };
  await L.pool(INDEX, 5, async ([s, name]) => {
    try { const { rows } = await yahoo(s, '1y'); const a = rows.at(-1), b = rows.at(-2), hi = Math.max(...rows.map((x) => x.c));
      out.index.push({ sym: s, name, date: a.d, close: r2(a.c), chgPct: r2((a.c / b.c - 1) * 100), fromHighPct: r2((a.c / hi - 1) * 100) }); }
    catch (e) { out.errors.push(`${s} ${e.message}`); }
  });
  await L.pool(MACRO, 5, async ([s, name, unit]) => {
    try { const { rows } = await yahoo(s, '1mo'); const a = rows.at(-1), b = rows.at(-2);
      out.macro.push(unit === 'bp' ? { sym: s, name, date: a.d, level: r2(a.c, 3), chgBp: r2((a.c - b.c) * 100, 1) } : { sym: s, name, date: a.d, level: r2(a.c), chgPct: r2((a.c / b.c - 1) * 100) }); }
    catch (e) { out.errors.push(`${s} ${e.message}`); }
  });
  await L.pool(ETF, 5, async ([s, name]) => {
    try { const { rows } = await yahoo(s, '3mo'); const a = rows.at(-1), b = rows.at(-2);
      const tv = (x) => (x.v || 0) * x.c, prev = rows.slice(-21, -1), avg = prev.reduce((x, y) => x + tv(y), 0) / prev.length;
      out.etf.push({ sym: s, name, date: a.d, chgPct: r2((a.c / b.c - 1) * 100), valueUsdM: r2(tv(a) / 1e6, 0), valueRatio20d: avg ? r2(tv(a) / avg) : null }); }
    catch (e) { out.errors.push(`${s} ${e.message}`); }
  });
  // 개별 종목·한국 관련 가격
  for (const [key, list] of [['stocks', US], ['link', LINK]]) {
    out[key] = [];
    await L.pool(list, 5, async ([s, name, kr]) => {
      try { const { rows } = await yahoo(s, '1mo'); const a = rows.at(-1), b = rows.at(-2), w = rows.at(-6);
        const prev = rows.slice(0, -1), avg = prev.reduce((x, y) => x + (y.v || 0), 0) / prev.length;
        out[key].push({ sym: s, name, ...(kr && { kr }), date: a.d, chgPct: r2((a.c / b.c - 1) * 100), chg5dPct: w ? r2((a.c / w.c - 1) * 100) : null, volumeX: avg > 0 && a.v ? r2(a.v / avg, 1) : null }); }
      catch (e) { out.errors.push(`${s} ${e.message}`); }
    });
    out[key].sort((a, b) => b.chgPct - a.chgPct);
  }
  // 미국장 마감 기준인지 확인해 적어 둔다
  try { const { end } = await after('SPY'); const d = out.etf.map((x) => x.date).sort().at(-1); out.usSession = { date: d, closeKst: L.kst(end * 1000).slice(0, 16).replace('T', ' '), closed: Date.now() / 1000 > end }; } catch (e) { out.errors.push('미국장 마감 ' + e.message); }
  await L.pool(out.stocks, 5, async (x) => { try { const { chg, end } = await after(x.sym); if (chg != null && new Date(end * 1000 - 5 * 3600e3).toISOString().slice(0, 10) === x.date) x.afterPct = chg; } catch (e) { out.errors.push(`${x.sym} 시간외 ${e.message}`); } });
  await calendar(out).catch((e) => out.errors.push('경제일정 ' + e.message));
  await earnings(out).catch((e) => out.errors.push('실적일정 ' + e.message));
  for (const ix of ['KOSPI', 'KOSDAQ']) {
    // 다음 금융의 일별 표: 장이 끝난 날만 쓴다(장 전에 0으로 비어 있던 문제가 없다)
    try {
      const [a, b] = (await L.daum(`/api/market_index/days?page=1&perPage=4&market=${ix}&pagination=true`)).map((x) => ({ ...x, day: x.date.slice(0, 10) })).filter((x) => x.day < L.kst().slice(0, 10) || L.kst().slice(11, 16) >= '16:00');
      const e = (v) => Math.round(v / 1e8);
      out.korea[ix] = { date: a.day, close: r2(a.tradePrice), chgPct: r2((a.tradePrice / b.tradePrice - 1) * 100), flowDate: a.day,
        flowKrw100m: { 개인: e(a.individualStraightPurchasePrice), 외국인: e(a.foreignStraightPurchasePrice), 기관: e(a.institutionStraightPurchasePrice) } };
    } catch (e) { out.errors.push(`${ix} 다음 ${e.message}`); }
  }
  const order = (key, list) => out[key].sort((a, b) => list.findIndex((x) => x[0] === a.sym) - list.findIndex((x) => x[0] === b.sym));
  order('index', INDEX); order('macro', MACRO);
  out.etf.sort((a, b) => b.chgPct - a.chgPct);
  fs.mkdirSync('work', { recursive: true });
  fs.writeFileSync('work/market.json', JSON.stringify(out, null, 1));
  console.log('market', out.index.length, out.macro.length, out.etf.length, Object.keys(out.korea).length, 'stocks', out.stocks.length, 'link', out.link.length, 'cal', out.calendar?.length, 'earn', out.earnings?.length, 'errors', out.errors.length, out.errors.join('; '));
  if (out.index.length < 5 || out.etf.length < 10) process.exit(1);
})();
