'use strict';
// 모닝 브리프용 시장 숫자: 간밤 미국장(지수·섹터 ETF·금리·환율·원자재) + 어제 국내장(코스피·코스닥·수급).
// 숫자는 이 스크립트만 만든다(Claude는 여기 있는 숫자만 인용). → work/market.json
const fs = require('fs');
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

async function yahoo(sym, range = '2mo') {
  const j = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`);
  const r = j.chart.result[0], q = r.indicators.quote[0];
  const rows = r.timestamp.map((t, i) => ({ d: new Date((t + r.meta.gmtoffset) * 1000).toISOString().slice(0, 10), c: q.close[i], v: q.volume?.[i] })).filter((x) => x.c != null);
  return { rows, price: r.meta.regularMarketPrice };
}

(async () => {
  const out = { at: new Date().toISOString(), index: [], macro: [], etf: [], korea: {}, errors: [] };
  for (const [s, name] of INDEX) {
    try { const { rows } = await yahoo(s, '1y'); const a = rows.at(-1), b = rows.at(-2), hi = Math.max(...rows.map((x) => x.c));
      out.index.push({ sym: s, name, date: a.d, close: r2(a.c), chgPct: r2((a.c / b.c - 1) * 100), fromHighPct: r2((a.c / hi - 1) * 100) }); }
    catch (e) { out.errors.push(`${s} ${e.message}`); }
  }
  for (const [s, name, unit] of MACRO) {
    try { const { rows } = await yahoo(s, '1mo'); const a = rows.at(-1), b = rows.at(-2);
      out.macro.push(unit === 'bp' ? { sym: s, name, date: a.d, level: r2(a.c, 3), chgBp: r2((a.c - b.c) * 100, 1) } : { sym: s, name, date: a.d, level: r2(a.c), chgPct: r2((a.c / b.c - 1) * 100) }); }
    catch (e) { out.errors.push(`${s} ${e.message}`); }
  }
  for (const [s, name] of ETF) {
    try { const { rows } = await yahoo(s, '3mo'); const a = rows.at(-1), b = rows.at(-2);
      const tv = (x) => (x.v || 0) * x.c, prev = rows.slice(-21, -1), avg = prev.reduce((x, y) => x + tv(y), 0) / prev.length;
      out.etf.push({ sym: s, name, date: a.d, chgPct: r2((a.c / b.c - 1) * 100), valueUsdM: r2(tv(a) / 1e6, 0), valueRatio20d: avg ? r2(tv(a) / avg) : null }); }
    catch (e) { out.errors.push(`${s} ${e.message}`); }
  }
  for (const ix of ['KOSPI', 'KOSDAQ']) {
    try {
      const end = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
      const rows = await get(`https://api.stock.naver.com/chart/domestic/index/${ix}/day?startDateTime=${+end - 300}0000&endDateTime=${end}2359`);
      const last = rows.filter((x) => x.closePrice > 0), a = last.at(-1), b = last.at(-2);
      const t = await get(`https://m.stock.naver.com/api/index/${ix}/trend`);
      const n = (s) => +String(s).replace(/[,+]/g, '');
      const f8 = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
      out.korea[ix] = { date: f8(a.localDate), close: r2(a.closePrice), chgPct: r2((a.closePrice / b.closePrice - 1) * 100),
        flowDate: f8(t.bizdate), flowKrw100m: { 개인: n(t.personalValue), 외국인: n(t.foreignValue), 기관: n(t.institutionalValue) } };
    } catch (e) { out.errors.push(`${ix} ${e.message}`); }
  }
  out.etf.sort((a, b) => b.chgPct - a.chgPct);
  fs.mkdirSync('work', { recursive: true });
  fs.writeFileSync('work/market.json', JSON.stringify(out, null, 1));
  console.log('market', out.index.length, out.macro.length, out.etf.length, Object.keys(out.korea).length, 'errors', out.errors.length);
  if (out.index.length < 5 || out.etf.length < 10) process.exit(1);
})();
