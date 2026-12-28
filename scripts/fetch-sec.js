'use strict';
// 미국 회사가 SEC에 직접 낸 공시(8-K, 외국 회사는 6-K) 원문. WSJ·CNBC는 읽을 수 없어서, 그 기사들의 바탕이 되는 실적 발표문·계약 공시를 직접 읽는다.
// 공식·무료, 키 없음(초당 10건 제한). 공시 목록(data.sec.gov)은 GitHub에서도 열리지만 원문(www.sec.gov)은 연락처를 밝히지 않으면 403으로 거절한다(2026-12-28 확인).
// 거절하면 돌아가지 않고 더 묻지 않는다: 그날은 '무슨 공시가 언제 나왔나'만 싣는다. fetch-body.js 뒤에 돌린다 → work/body-sec-*.txt, work/news.json에 s1, s2 … 번호로 더한다
const fs = require('fs');
const L = require('./lib');
// SEC는 자동 접속에 연락처를 밝히라고 한다: 주인이 Secrets에 직접 넣은 SEC_CONTACT(없으면 이름만). sec.gov 밖으로 보내거나 기록에 찍지 않는다
const UA = { 'User-Agent': 'autoinvest-news ' + (process.env.SEC_CONTACT || 'reader').trim() }, MAX = 15, LEN = 3000;
const ITEM = { 1.01: '중요 계약', 1.02: '계약 종료', 1.05: '사이버 사고', 2.01: '인수·매각 완료', 2.02: '실적 발표', 2.05: '구조조정', 2.06: '자산 손상', 3.01: '상장 유지 문제', 4.02: '재무제표 정정', 5.02: '임원 변경', 7.01: '회사 발표', 8.01: '기타 중요 사항' };
// 회사 번호(CIK): sec.gov/files/company_tickers.json에서 2026-12-28에 옮김. fetch-market.js의 US 목록에 회사를 더하면 여기도 더한다
const CIK = { NVDA: 1045810, AVGO: 1730168, AMD: 2488, MU: 723125, SNDK: 2023554, TSM: 1046179, INTC: 50863, AMAT: 6951, LRCX: 707549, ASML: 937966, AAPL: 320193, MSFT: 789019, GOOGL: 1652044, META: 1326801, AMZN: 1018724, ORCL: 1341439, TSLA: 1318605, GM: 1467858, ALB: 915913, FSLR: 1274494, GEV: 1996810, ETN: 1551182, VST: 1692819, CCJ: 1009001, SMR: 1822966, LMT: 936468, BA: 12927, DAL: 27904, CAT: 18230, NUE: 73309, XOM: 2115436, DOW: 1751788, LLY: 59478, EL: 1001250, NFLX: 1065280, JPM: 19617, COIN: 1679788 };
// 전체 60초 안에서만 받는다. 원문 쪽(www)이 한 번 거절하면(403) 그 뒤로는 묻지 않는다
const end = Date.now() + 60e3; let refused = false;
async function get(u) {
  await L.sleep(500);   // 네 개씩 나란히 = 초당 8건 아래
  const www = u.startsWith('https://www.'), left = end - Date.now();
  if (www && refused) throw new Error('원문 거절됨');
  if (left < 500) throw new Error('시간 초과');
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(Math.min(left, 15000)) });
  if (www && r.status === 403) refused = true;
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
const plain = (h) => L.decode(h.replace(/<ix:header[\s\S]*?<\/ix:header>|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))).replace(/[☐☒\u200b\u00a0]/g, ' ').replace(/\s+/g, ' ');
// 표지와 맨 뒤 면책 문구는 버린다. 전망(다음 분기 가이던스)이 뒤쪽에 있으면 그 부분을 따로 붙인다
function trim(t, cover) {
  const f = Math.max(t.lastIndexOf('Form 40-F') + 9, t.lastIndexOf('Rule 101(b)(7)') + 14), i = !cover ? 0 : f > 14 ? f : t.search(/Item\s*\d\.\d\d/i);
  const s = t.slice(Math.max(i, 0)), tail = s.slice(600), cuts = [/forward[- ]looking statements? (?:are|involve|include|within|reflect)|cautionary (?:note|statement)/i, /\bSIGNATURES?\b/].map((re) => tail.search(re)).filter((n) => n >= 0), end = cuts.length ? Math.min(...cuts) : -1, all = end < 0 ? s : s.slice(0, 600 + end);
  const k = all.slice(LEN - 300).search(/(?:Business |Financial |Q\d |Fiscal )?(?:Outlook|OUTLOOK|Guidance|GUIDANCE)\b/);   // 큰 글씨 제목만(소문자 guidance는 본문 글)
  return (all.slice(0, LEN) + (k >= 0 ? ' … ' + all.slice(Math.max(LEN - 300 + k, LEN)).slice(0, 1200) : '')).trim();
}
(async () => {
  const names = new Map(JSON.parse(fs.readFileSync('work/market.json', 'utf8')).stocks.map((x) => [x.sym, x]));
  let since = Date.now() - 36 * 3600e3;
  try { since = Math.min(since, Date.parse((await L.closedDays(1))[0].day + 'T15:30:00+09:00')); } catch (e) { console.error('직전 거래일:', e.message); }
  if (process.env.SEC_DAYS) since = Date.now() - process.env.SEC_DAYS * 864e5;   // 시험용
  const cik = Object.entries(CIK).filter(([s]) => names.has(s));
  const list = [], errors = [...names.keys()].filter((s) => !CIK[s]).map((s) => s + ' 번호 없음');
  await L.pool(cik, 4, async ([sym, id]) => { try {
    const f = JSON.parse(await get(`https://data.sec.gov/submissions/CIK${String(id).padStart(10, '0')}.json`)).filings.recent;
    f.form.forEach((form, i) => {
      const at = Date.parse(f.acceptanceDateTime[i]), kinds = String(f.items[i]).split(',').map((k) => ITEM[+k]).filter(Boolean);
      if (at >= since && (/^6-K/.test(form) || (/^8-K/.test(form) && kinds.length))) list.push({ sym, form, at, kinds, dir: `https://www.sec.gov/Archives/edgar/data/${id}/${f.accessionNumber[i].replace(/-/g, '')}/`, doc: f.primaryDocument[i] });
    });
  } catch (e) { errors.push(`${sym} ${e.message}`); } });
  list.sort((a, b) => b.kinds.includes('실적 발표') - a.kinds.includes('실적 발표') || b.at - a.at);
  const news = JSON.parse(fs.readFileSync('work/news.json', 'utf8')), lines = [];
  let done = 0;
  await L.pool(list, 4, async (x) => {
    x.link = x.dir; if (done >= MAX || refused || Date.now() > end) return;
    let pr; try {
      const htm = JSON.parse(await get(x.dir + 'index.json')).directory.item.map((i) => i.name).filter((n) => /\.html?$/i.test(n));
      pr = [/ex(?:hibit)?[-_.]?99[-_.]?0?1(?!\d)/i, /press-?_?release/i, /ex(?:hibit)?[-_.]?99(?![-_.]?\d)/i].map((re) => htm.find((n) => re.test(n))).find(Boolean);   // 붙임 99.1 = 보도자료
    } catch (e) { errors.push(`${x.sym} 붙임 목록 ${e.message}`); }
    for (const [doc, cover] of [[pr, false], [x.doc, true]]) {   // 보도자료가 없거나 짧으면 공시 본문
      if (!doc) continue;
      try { const t = trim(plain(await get(x.dir + doc)), cover); if (t.length >= 150) { x.text = t; x.link = x.dir + doc; done++; return; } } catch (e) { errors.push(`${x.sym} ${e.message}`); }
    }
  });
  for (const x of list.sort((a, b) => !!b.text - !!a.text).slice(0, MAX)) {
    const n = names.get(x.sym), row = { id: 's' + (lines.length + 1), region: 'US', source: 'SEC 공시', title: `${n.name} ${x.form} ${x.kinds.join('·') || '회사 발표'}`, summary: '', link: x.link, ...(x.text && { full: 1 }), at: new Date(x.at).toISOString() };
    news.push(row); lines.push(`${row.id} [US SEC 공시 ${L.kst(x.at).slice(5, 16).replace('T', ' ')} · 이어지는 국내 업종 ${n.kr}] ${row.title} || ${x.text || '(원문은 받지 못함. 내용을 짐작하지 말고 이 공시가 나왔다는 사실만 쓸 것)'}`);
  }
  fs.writeFileSync('work/news.tmp', JSON.stringify(news)); fs.renameSync('work/news.tmp', 'work/news.json');
  console.log('SEC 공시', list.length, '실음', lines.length, '원문', list.filter((x) => x.text).length, L.chunks(fs, 'body-sec', lines).join(' '), errors.length ? '오류 ' + errors.join('; ') : '');
})().catch((e) => { console.error(e); process.exit(1); });
