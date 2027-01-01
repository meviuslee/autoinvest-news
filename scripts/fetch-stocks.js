'use strict';
// 종목별 자료: 시세·거래대금·외국인/기관 수급·뉴스(다음 금융), 공시(금융감독원 DART), 증권사 리포트(한경 컨센서스).
// node scripts/fetch-stocks.js brief   → 브리프 후보 200종목
// node scripts/fetch-stocks.js company → 시가총액 1조 이상(앱에서 종목을 눌렀을 때 보여 줄 자료)
// → work/stocks.json(전부) + AI가 읽을 work/stocks-*.txt, work/stock-news-*.txt. 숫자는 이 스크립트만 만든다.
const fs = require('fs');
const L = require('./lib');
const { chart } = require('./chart');
const { avoid } = require('./avoid');
const mode = process.argv[2] === 'company' ? 'company' : 'brief';
const cand = new Set(JSON.parse(fs.readFileSync('scripts/kr-candidates.json', 'utf8')).map((x) => x.code));
const list = JSON.parse(fs.readFileSync('scripts/kr-companies.json', 'utf8')).filter((x) => mode === 'company' || cand.has(x.code));
const eok = (won) => Math.round(won / 1e8);   // 억원
const errors = {};
const miss = (k, e) => { (errors[k] ||= { n: 0, last: '' }).n++; errors[k].last = e.message; };
// 종목 소식이 아닌 공시(펀드·파생상품 발행, 정기 신고)
const DULL = /투자설명서|일괄신고|증권발행실적|파생결합|효력발생|특정증권등소유|집합투자|소액공모|의결권행사|대규모기업집단|지급수단별|동일인등출자|기업지배구조|특수관계인|채무증권|사채권|상장지수증권|변경상장|추가상장/;
// 여러 종목을 한꺼번에 다룬 시황 기사
const WIDE = /기업공시 \[|장중시황|개장시황|마감시황|시황\]|코스피.{0,12}(출발|마감|하락|상승|약세|강세|보합)|공매도|특징주 정리|오늘의 증시/;

const hist = new Map();   // 피할 종목 계산용: 최근 30거래일 종가·거래량, 외국인 순매수(주)
async function prices(x, lastDay) {
  const [days, inv] = await Promise.all([
    L.daum(`/api/quote/A${x.code}/days?symbolCode=A${x.code}&page=1&perPage=${mode === 'brief' ? 260 : 26}&pagination=true`).catch((e) => { miss('시세', e); return []; }),
    L.daum(`/api/investor/days?symbolCode=A${x.code}&page=1&perPage=7&pagination=true`).catch((e) => { miss('수급', e); return []; })]);
  const d = days.filter((r) => r.date.slice(0, 10) <= lastDay && r.tradePrice > 0), a = d[0];
  if (a && a.date.slice(0, 10) === lastDay) {
    const ret = (n) => (d[n] ? L.r2((a.tradePrice / d[n].tradePrice - 1) * 100) : null);
    const avg = d.slice(1, 21).reduce((s, r) => s + r.accTradePrice, 0) / Math.min(20, d.length - 1);
    Object.assign(x, { day: lastDay, close: a.tradePrice, d1: ret(1), d5: ret(5), d20: ret(20), value: eok(a.accTradePrice), valueX: avg > 0 ? L.r2(a.accTradePrice / avg, 1) : null, ...(mode === 'brief' && { chart: chart(d) }) });
  }
  if (mode === 'brief') hist.set(x.code, { days: d.slice(0, 30).map((r) => ({ date: r.date.slice(0, 10), close: r.tradePrice, vol: r.accTradeVolume })), frg: inv.filter((r) => r.date.slice(0, 10) <= lastDay).map((r) => ({ date: r.date.slice(0, 10), n: r.foreignStraightPurchaseVolume })) });
  // 수급은 주식 수 × 그날 가격으로 어림한 금액. 모두 0이면 아직 집계 전이라 비워 둔다
  const f = inv.filter((r) => r.date.slice(0, 10) <= lastDay);
  if (f[0]?.date.slice(0, 10) === lastDay && (f[0].foreignStraightPurchaseVolume || f[0].institutionStraightPurchaseVolume)) {
    const sum = (k, n) => eok(f.slice(0, n).reduce((s, r) => s + (r[k] || 0) * r.tradePrice, 0));
    Object.assign(x, { frg: sum('foreignStraightPurchaseVolume', 1), inst: sum('institutionStraightPurchaseVolume', 1), frg5: f.length >= 5 ? sum('foreignStraightPurchaseVolume', 5) : null, inst5: f.length >= 5 ? sum('institutionStraightPurchaseVolume', 5) : null });
  }
}
// 08:30 재확인 때만: 장 시작 전 거래(넥스트레이드 08:00~08:50) 가격이 보이면 전일 종가 대비 %. 안 보이면 비워 둔다
const preSeen = {};   // 장전 가격이 비면 왜 비었는지 기록에 남긴다(2026-12-29·30 두 번 0종목)
async function preMarket(x, today) {
  try {
    const j = await L.json(`https://finance.daum.net/api/quotes/A${x.code}?summary=false`, { Referer: 'https://finance.daum.net/' }, 1), t = String(j.tradeTime || '').padStart(6, '0');
    const k = `${j.tradeDate} ${t.slice(0, 2)}시 ${j.marketStatus}`; preSeen[k] = (preSeen[k] || 0) + 1;
    if (j.tradeDate === today.replace(/-/g, '') && t >= '080000' && t < '090000' && j.tradePrice > 0 && x.close > 0) x.pre = L.r2((j.tradePrice / x.close - 1) * 100);
  } catch (e) { miss('장전 가격', e); }
}
const same = (t) => t.replace(/\[[^\]]*\]/g, '').replace(/[^0-9A-Za-z가-힣]/g, '').slice(0, 16);   // 여러 언론사의 같은 소식
async function news(x, since) {
  try {
    const rows = await L.daum(`/content/news?page=1&perPage=20&category=stock&searchType=all&keyword=A${x.code}&pagination=true`);
    const seen = new Set();
    x.news = rows.filter((r) => r.createdAt >= since && !WIDE.test(r.title)).map((r) => ({ title: L.decode(r.title), sum: L.decode(r.summary || '').slice(0, 300), src: r.cpKorName, at: r.createdAt.slice(0, 16), link: 'https://v.daum.net/v/' + r.newsId, hit: r.title.includes(x.name) }))
      .filter((r) => (r.hit || r.sum.includes(x.name)) && !seen.has(same(r.title)) && seen.add(same(r.title)))
      .sort((a, b) => b.hit - a.hit || (a.at < b.at ? 1 : -1)).slice(0, mode === 'company' ? 8 : 4);
  } catch (e) { miss('뉴스', e); x.news = null; }
}
// 직전 거래일 15:20 뒤에 나온 잠정 실적 공시(시가총액 1조 이상 전부). 앱의 '실적 먼저·실적만' 규칙이 쓴다. 시각을 모르면 넣지 않는다
const EARN = /잠정\)실적/, corps = new Map(JSON.parse(fs.readFileSync('scripts/kr-companies.json', 'utf8')).filter((x) => x.corp).map((x) => [x.corp, x]));
function earning(out, x, title, at, since) {
  if (x && /\d\d:\d\d$/.test(at) && at >= since && EARN.test(title.replace(/\s/g, '')) && !/정정/.test(title) && !out.some((e) => e.code === x.code)) out.push({ code: x.code, name: x.name, at });
}
// 금융감독원 DART 날짜별 전체 공시 → 회사 고유번호로 우리 종목에 붙인다
async function disclosures(byCorp, from, today, earn = null) {
  if (webDown) throw new Error('홈페이지 건너뜀');
  let total = 0;
  for (let t = Date.parse(from); t <= Date.parse(today); t += 864e5) {
    const day = new Date(t).toISOString().slice(0, 10).replace(/-/g, '.');
    for (let p = 1; p <= 25; p++) {
      const h = await L.text(`https://dart.fss.or.kr/dsac001/search.ax?selectDate=${day}&pageGrouping=A&mdayCnt=0&sort=&series=&currentPage=${p}`);
      const rows = h.split('<tr>').slice(1).filter((r) => /rcpNo=/.test(r));
      for (const r of rows) {
        const corp = (r.match(/openCorpInfoNew\('(\d+)'/) || [])[1], x = byCorp.get(corp); total++;
        if (!x && !corps.has(corp)) continue;
        const no = r.match(/rcpNo=(\d+)/)[1], title = L.decode((r.match(/id="r_\d+"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || ''), hm = (r.match(/(\d\d:\d\d)/) || [])[1] || '';
        const at = `${day.replace(/\./g, '-')} ${hm}`;
        if (earn) earning(earn, corps.get(corp), title, at, `${from} 15:20`);
        if (x && title && !DULL.test(title) && !x.disc.some((d) => d.link.includes(no))) x.disc.push({ title, src: 'DART 공시', at, link: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${no}` });
      }
      if (rows.length < 100) break;
      await L.sleep(400);
    }
  }
  if (!total) throw new Error('DART 목록이 비었거나 형식이 바뀜');
}
// 홈페이지가 막히면 금융감독원 공식 API(OpenDART)로. 키는 GitHub Secrets에만 있고 오류 글에도 주소를 남기지 않는다. 시각이 없어 날짜만 적는다
const KEY = process.env.DART_API_KEY || '', API = 'https://opendart.fss.or.kr/api/';
async function openDart(byCorp, from, today) {
  if (!KEY) throw new Error('OpenDART 키가 없음');
  const d8 = (d) => d.replace(/-/g, '');
  for (let p = 1, last = 1; p <= last && p <= 80; p++) {
    const j = await L.json(`${API}list.json?crtfc_key=${KEY}&bgn_de=${d8(from)}&end_de=${d8(today)}&page_no=${p}&page_count=100`).catch(() => { throw new Error('OpenDART 연결 실패'); });   // 원래 오류 글은 버린다(키가 섞이지 않게)
    if (j.status === '013') return;   // 그 기간에 공시가 없음
    if (j.status !== '000') throw new Error('OpenDART ' + j.status);
    last = j.total_page;
    for (const r of j.list) {
      const x = byCorp.get(r.corp_code), title = L.decode(r.report_nm);
      if (x && !DULL.test(title) && !x.disc.some((d) => d.link.includes(r.rcept_no))) x.disc.push({ title, src: 'DART 공시', at: r.rcept_dt.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), link: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${r.rcept_no}` });
    }
    await L.sleep(700);
  }
}
// 지난 한 달 잠정 실적을 낸 날(피할 종목용). 공정공시만 불러 20쪽 안팎
async function earnDays(byCorp, today) {
  if (!KEY) throw new Error('OpenDART 키가 없음');
  const d8 = (d) => d.replace(/-/g, ''), from = new Date(Date.parse(today) - 35 * 864e5).toISOString().slice(0, 10), out = new Map();
  for (let p = 1, last = 1; p <= last; p++) {
    const j = await L.json(`${API}list.json?crtfc_key=${KEY}&bgn_de=${d8(from)}&end_de=${d8(today)}&pblntf_detail_ty=I002&page_no=${p}&page_count=100`).catch(() => { throw new Error('OpenDART 연결 실패'); });
    if (j.status === '013') return out;
    if (j.status !== '000') throw new Error('OpenDART ' + j.status);
    last = j.total_page; if (last > 80) throw new Error('OpenDART 목록이 너무 김');
    for (const r of j.list) { const x = byCorp.get(r.corp_code), t = r.report_nm.replace(/\s/g, ''); if (x && EARN.test(t) && !/정정/.test(t)) out.set(x.code, [...(out.get(x.code) || []), r.rcept_dt.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')]); }
    await L.sleep(700);
  }
  return out;
}
// 공시 원문(압축 파일)에서 첫 문서만 글로
async function openDoc(no) {
  if (!KEY) throw new Error('OpenDART 키가 없음');
  const r = await fetch(`${API}document.xml?crtfc_key=${KEY}&rcept_no=${no}`, { signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('OpenDART 연결 실패'); }), b = Buffer.from(await r.arrayBuffer());
  const end = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')); if (end < 0) throw new Error('OpenDART 원문 없음');
  const c = b.readUInt32LE(end + 16), size = b.readUInt32LE(c + 20), at = b.readUInt32LE(c + 42), start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(start, start + size);
  const doc = b.readUInt16LE(c + 10) ? require('zlib').inflateRawSync(raw) : raw;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(doc); } catch { return new TextDecoder('euc-kr').decode(doc); }   // 문서에 적힌 글자 방식이 실제와 다를 때가 있다
}
async function webDoc(no, link) {
  const m = (await L.text(link, {}, 2)).match(/viewDoc\("(\d+)", "(\d+)", "(\d*)", "(\d*)", "(\d*)", "([^"]*)"/);
  if (!m) throw new Error('DART 본문 형식이 바뀜');
  return L.text(`https://dart.fss.or.kr/report/viewer.do?rcpNo=${no}&dcmNo=${m[2]}&eleId=${m[3] || 0}&offset=${m[4] || 0}&length=${m[5] || 0}&dtd=${m[6]}`, {}, 2);
}
// 금액이 중요한 공시는 본문에서 핵심 줄만 덧붙인다(계약금액·매출 대비·상대 등)
const BIG = /공급계약|시설투자|자기주식|영업\(잠정\)실적|영업실적|유형자산|무상증자|유상증자|현금ㆍ현물배당|현금ㆍ현물 배당|임상시험|품목허가|주식소각/;
let webDown = !!process.env.DART_WEB_DOWN;   // 목록부터 막혔으면 본문도 홈페이지를 두드리지 않는다(시험할 때도 씀)
async function detail(d) {
  try {
    const no = d.link.split('=')[1], t = L.decode((await (webDown ? openDoc(no) : webDoc(no, d.link).catch(() => openDoc(no)))).replace(/<style[\s\S]*?<\/style>/gi, ' '));
    const one = (re) => (t.match(re) || [])[1]?.trim();
    const sum = one(/계약금액(?:\(원\)|총액\(원\))? ?([0-9][0-9,]{6,})/), rate = one(/매출액 ?대비\(%\) ?([0-9.,]+)/), who = one(/계약상대(?:방)? (.{2,40}?) - /);
    // 계약은 금액·매출 대비·상대, 나머지는 본문 앞부분(정정이면 정정 사유부터)
    d.body = sum && /공급계약/.test(d.title) ? `계약금액 ${eok(+sum.replace(/,/g, '')).toLocaleString('en-US')}억원${rate ? `(매출 대비 ${rate}%)` : ''}${who ? ` 상대 ${who}` : ''}${/최초 계약|변경계약/.test(t) ? ' · 기존 계약의 변경' : ''}`
      : t.slice(Math.max(0, t.includes('정정사유') ? t.indexOf('정정사유') : t.indexOf(' 1. '))).slice(0, 220);
  } catch (e) { miss('공시 본문', e); }
}
async function reports(byCode, from, today) {
  for (let p = 1; p <= 4; p++) {
    const h = await L.text(`https://consensus.hankyung.com/analysis/list?skinType=business&sdate=${from}&edate=${today}&now_page=${p}&pagenum=80`);
    const rows = h.slice(h.indexOf('<tbody')).split(/<tr[\s>]/).slice(1);
    for (const r of rows) {
      const td = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
      const title = L.decode((td[1]?.match(/<a [^>]*>([\s\S]*?)<\/a>/) || [])[1] || ''), x = byCode.get((title.match(/\((\d{6})\)/) || [])[1]);
      const id = (r.match(/report_idx=(\d+)/) || [])[1];
      if (!x || !id || x.rep.some((q) => q.link.endsWith('=' + id))) continue;
      const target = +L.decode(td[2] || '').replace(/,/g, '') || null;
      x.rep.push({ title: title.replace(/^.*?\(\d{6}\)\s*/, ''), src: L.decode(td[5] || '') + ' 리포트', at: L.decode(td[0]), kind: mode === 'brief' && L.decode(td[0]) === from ? 'old' : undefined, target, view: L.decode(td[3] || '') || null, link: `https://consensus.hankyung.com/analysis/downpdf?report_idx=${id}` });
    }
    if (rows.length < 80) break;
  }
}

(async () => {
  const now = Date.now(), today = L.kst(now).slice(0, 10);
  const days = await L.closedDays(6, now), lastDay = days[0].day;
  // 직전 거래일 장이 끝난 뒤부터의 소식. 앱에서 보는 자료는 조금 더 길게(닷새 전 거래일부터)
  const sinceDay = mode === 'company' ? days[4].day : lastDay, since = sinceDay + (mode === 'company' ? ' 00:00' : ' 15:30');
  const late = (d) => d.at >= (d.at.length > 10 ? since : sinceDay);   // 시각을 모르는 공시는 날짜로만
  for (const x of list) Object.assign(x, { disc: [], rep: [], news: [] });
  const byCorp = new Map(list.filter((x) => x.corp).map((x) => [x.corp, x]));
  const earned = mode === 'brief' ? earnDays(byCorp, today).catch((e) => { miss('지난 실적', e); return null; }) : null;   // 시세를 받는 동안 같이
  await L.pool(list, 6, async (x) => { await prices(x, lastDay); await news(x, since); if (process.env.REFRESH) await preMarket(x, today); });
  // 앞서 만든 종목별 파일이 있으면 그 뒤 날짜만 새로 읽는다
  let dartFrom = sinceDay;
  if (mode === 'company') {
    const old = list.map((x) => { try { const o = JSON.parse(fs.readFileSync(`company/${x.code}.json`, 'utf8')); return o.discOk ? o : null; } catch { return null; } });
    if (old.every(Boolean)) {   // 하나라도 없으면 처음부터 다 읽는다
      dartFrom = old.map((o) => L.kst(Date.parse(o.at)).slice(0, 10)).reduce((p, q) => (p < q ? p : q)); if (dartFrom < sinceDay) dartFrom = sinceDay;
      list.forEach((x, i) => { x.disc = old[i].items.filter((d) => d.kind === '공시' && late(d) && /rcpNo=/.test(d.link)).map(({ title, src, at, link, body }) => ({ title, src, at, link, body })); });
    }
  }
  const av = mode === 'brief' ? avoid(hist, await earned, lastDay) : null, no = new Map((av?.list || []).map((x) => [x.code, x.why]));
  if (av) for (const [k, n] of [['earn', '지난 실적'], ['flow', '외국인 순매도']]) if (!av.ok[k]) console.log(`::warning::피할 종목: ${n} 자료가 없어 그 까닭은 빠짐`);
  let earn = mode === 'brief' ? [] : null;
  await disclosures(byCorp, dartFrom, today, earn).catch((e) => { earn = null; console.error('DART 홈페이지:', e.message, '→ OpenDART로'); webDown = true; return openDart(byCorp, dartFrom, today); }).catch(async (e) => {
    // 둘 다 막히면 다음 금융(코스콤 공시)에서 종목별로 받는다
    miss('DART', e); console.error('DART:', e.message, '→ 다음 금융 공시로');
    await L.pool(list, 6, async (x) => {
      try { const more = (await L.daum(`/api/disclosures?symbolCode=A${x.code}&page=1&perPage=10`)).filter((d) => !DULL.test(d.title)).map((d) => ({ title: L.decode(d.title).replace(/^\S*\(주\)\S*\s+/, ''), src: '거래소 공시', at: d.createdAt.slice(0, 16), link: `https://finance.daum.net/quotes/A${x.code}#disclosures` }));
        x.disc.push(...more.filter((d) => !x.disc.some((o) => o.title === d.title && o.at.slice(0, 10) === d.at.slice(0, 10)))); }
      catch (err) { miss('공시', err); }
    });
  });
  await L.pool(list.flatMap((x) => x.disc).filter((d) => late(d) && /rcpNo=/.test(d.link) && BIG.test(d.title)).filter((d) => !d.body).slice(0, 40), 1, async (d) => { await detail(d); await L.sleep(400); });   // DART는 천천히(몰아서 부르면 막는다)
  await reports(new Map(list.map((x) => [x.code, x])), sinceDay, today).catch((e) => miss('리포트', e));

  // 근거 번호: 뉴스 n, 공시 d, 리포트 r. AI는 이 번호로만 근거를 댄다
  const c = { n: 0, d: 0, r: 0 }, tag = (k, a) => (a || []).forEach((i) => { i.id = k + (++c[k]); });
  for (const x of list) { x.disc = x.disc.filter(late); tag('n', x.news); tag('d', x.disc); tag('r', x.rep); }
  const priced = list.filter((x) => x.d1 != null).length, flowed = list.filter((x) => x.frg != null).length;
  const s = (v, u = '') => (v == null ? '모름' : (v > 0 ? '+' : '') + v + u);
  const rows = list.map((x) => `${x.code} ${x.name} | 전일 ${s(x.d1, '%')} 5일 ${s(x.d5, '%')} 20일 ${s(x.d20, '%')}${x.pre != null ? ` 오늘 장전 ${s(x.pre, '%')}` : ''} | 대금 ${x.value ?? '모름'}억(${x.valueX ?? '?'}배)${x.chart ? ` | 차트 20일선 ${s(x.chart.m20, '%')} 60일선 ${s(x.chart.m60, '%')}${x.chart.hot.length ? ` 과열(${x.chart.hot.join('·')})` : ''}${x.chart.dip.length ? ` 눌림(${x.chart.dip.join('·')})` : ''}` : ' | 차트 모름'}${no.has(x.code) ? ` | 피할 종목(${no.get(x.code)})` : ''} | 외인 ${s(x.frg)} 5일 ${s(x.frg5)} | 기관 ${s(x.inst)} 5일 ${s(x.inst5)} | 소식 ${[...(x.news || []), ...x.disc, ...x.rep].map((i) => i.id).join(',') || '없음'}`);
  const notes = list.flatMap((x) => [...(x.news || []), ...x.disc, ...x.rep].map((i) => `${i.id} ${x.code} ${x.name} [${i.at.slice(5)} ${i.src}] ${i.title}${i.body ? ` — ${i.body}` : ''}${i.hit && i.sum ? ` — ${i.sum.slice(0, 110)}` : ''}${i.id[0] === 'd' && i.at.length === 10 ? ' (낸 시각 모름 — 장중에 이미 반영됐을 수 있음)' : ''}${i.kind === 'old' ? ' (직전 거래일 발간 — 이미 반영됐을 수 있음)' : ''}${i.target ? ` (목표가 ${i.target.toLocaleString('en-US')}원)` : ''}`));
  fs.mkdirSync('work', { recursive: true });
  const files = [...L.chunks(fs, 'stocks', rows), ...L.chunks(fs, 'stock-news', notes)];
  fs.writeFileSync('work/stocks.json', JSON.stringify({ v: 1, at: new Date(now).toISOString(), day: lastDay, since, errors, earn, ...(av && (av.ok.earn || av.ok.flow) && { avoid: av.list }), files, stocks: list.map(({ corp, mk, ...x }) => x) }));
  console.log(mode, '종목', list.length, '시세', priced, '수급', flowed, '뉴스', c.n, '공시', c.d, '리포트', c.r, '기준', lastDay, since, JSON.stringify(errors), files.join(' '), av ? '피할 ' + av.list.length + JSON.stringify(av.ok) : '', earn ? '실적 ' + earn.map((e) => e.name).join('·') : '실적 모름', process.env.REFRESH ? '장전 ' + list.filter((x) => x.pre != null).length + ' ' + JSON.stringify(preSeen) : '');
  if (priced < list.length * 0.8) { console.error('시세를 못 받은 종목이 너무 많음'); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
