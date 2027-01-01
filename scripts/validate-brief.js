'use strict';
// Claude가 쓴 work/brief.json 검사 → brief/<날짜>.json · brief-latest.json · brief/index.json
// 글 속 퍼센트·bp 숫자는 work/market.json에 있는 값이어야 한다(지어낸 숫자 차단).
const fs = require('fs');
const KR = ['반도체', '은행', '자동차', '건설', '증권', '철강', '에너지화학', '운송', '2차전지', '바이오', '소프트웨어', '화장품', '헬스케어', '중공업', '기계장비', '미디어', '생활소비재', '방산', '조선'];
const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const fail = (m) => { console.error('검사 실패:', m); process.exit(1); };
let b; try { b = JSON.parse(fs.readFileSync('work/brief.json', 'utf8')); } catch (e) { fail('JSON 아님: ' + e.message); }
let stocks = { stocks: [] }; try { stocks = JSON.parse(fs.readFileSync('work/stocks.json', 'utf8')); } catch { console.error('종목 자료 없음(글만 검사)'); }
let read = { read: 0, nums: {} }; try { read = JSON.parse(fs.readFileSync('work/body-nums.json', 'utf8')); } catch { console.error('본문 자료 없음'); }
let first = null; try { first = JSON.parse(fs.readFileSync('work/first.json', 'utf8')); } catch { /* 첫 브리프 */ }   // 08:30 재확인이면 새벽 브리프
const market = JSON.parse(fs.readFileSync('work/market.json', 'utf8'));
const news = JSON.parse(fs.readFileSync('work/news.json', 'utf8'));
const str = (x, min = 1) => typeof x === 'string' && x.length >= min;
for (const k of ['headline', 'summary', 'us', 'macro', 'korea']) if (!str(b[k], k === 'headline' ? 5 : 20)) fail(k);
if (!b.koreaBias || typeof b.koreaBias !== 'object') fail('koreaBias');
for (const n of KR) if (![-1, 0, 1].includes(b.koreaBias[n])) fail(`koreaBias ${n}`);
// picks: 후보 목록에 있는 종목만, 중복 없이 최대 12개, 순위 순서(1위가 가장 큰 금액) (코드 문자열 배열로 정리, 이유는 pickWhy)
const cand = new Map(JSON.parse(fs.readFileSync('scripts/kr-candidates.json', 'utf8')).map((x) => [x.code, x.name]));
const picks = [], pickWhy = {};
for (const x of Array.isArray(b.picks) ? b.picks : []) { const c = String(x?.code ?? x); if (cand.has(c) && !picks.includes(c) && picks.length < 12) { picks.push(c); pickWhy[c] = String(x?.why || ''); } }
// 추천 종목의 호재·주의: 근거 번호(n 뉴스, d 공시, r 리포트)가 실제로 그 종목 자료에 있을 때만 싣는다. 제목·링크는 프로그램이 붙인다
const byCode = new Map(stocks.stocks.map((x) => [x.code, x]));
const nums = (o, out = []) => { for (const v of Object.values(o || {})) { if (typeof v === 'number') out.push(v); else if (v && typeof v === 'object') nums(v, out); } return out; };
const inText = (t) => [...String(t).matchAll(/\d+(?:\.\d+)?/g)].map((m) => +m[0]);
const marketNums = nums(market);
// 문장마다: 퍼센트·억원·원 숫자가 그 종목 자료(표·근거 글)나 시장 숫자에 없으면 그 문장을 뺀다
function honest(textIn, known) {
  return String(textIn || '').split(/(?<=[.!?요다])\s+/).filter((q) => [...q.replace(/(\d),(?=\d{3})/g, '$1').matchAll(/([+-]?\d+(?:\.\d+)?)\s*(%|bp|배|억|조|만|원)/g)].every((m) => { const v = Math.abs(+m[1]), sg = /^[+-]/.test(m[1]) ? Math.sign(+m[1]) : 0; return known.some((k) => (!sg || !k || Math.sign(k) === sg) && (Math.abs(Math.abs(k) - v) <= 0.051 || (v >= 100 && Math.abs(Math.abs(k) - v) <= 1))); })).join(' ').trim();
}
const pickInfo = {}, cut = [];
for (const x of Array.isArray(b.picks) ? b.picks : []) {
  const c = String(x?.code ?? x), st = byCode.get(c);
  if (!picks.includes(c) || pickInfo[c]) continue;
  const items = new Map((st ? [...(st.news || []), ...st.disc, ...st.rep] : []).map((i) => [i.id, i]));
  const known = [...Object.values(read.nums).filter((x) => x.codes.includes(c)).flatMap((x) => x.nums), ...marketNums, ...nums(st && { ...st, news: 0, disc: 0, rep: 0 }), ...[...items.values()].flatMap((i) => inText((i.title + ' ' + (i.body || '') + ' ' + (i.sum || '') + ' ' + (i.target || '')).replace(/(\d),(?=\d{3})/g, '$1')))];
  const pick = (arr) => (Array.isArray(arr) ? arr : []).filter((g) => items.has(g?.id)).slice(0, 3).map((g) => { const i = items.get(g.id); return { title: i.title, src: i.src, at: i.at, link: i.link, note: honest(g.note, known).slice(0, 160) }; });
  const why = honest(x?.why, known); if (why !== String(x?.why || '').trim()) cut.push(c);
  pickWhy[c] = why || '수치를 확인하지 못해 이유 글을 뺐어요.';
  pickInfo[c] = { good: pick(x?.good), bad: pick(x?.bad), stat: st ? { day: st.day, d1: st.d1, d5: st.d5, value: st.value, valueX: st.valueX, frg: st.frg, inst: st.inst, frg5: st.frg5, inst5: st.inst5 } : null };
}
b.picks = picks; b.pickWhy = pickWhy; b.pickInfo = pickInfo; b.pickNames = Object.fromEntries(picks.map((c) => [c, cand.get(c)])); delete b.focus;
const syms = new Set(market.etf.map((e) => e.sym));
b.usSectors = (Array.isArray(b.usSectors) ? b.usSectors : []).filter((s) => s && syms.has(s.sym)).slice(0, 8)
  .map((s) => ({ sym: s.sym, view: String(s.view || ''), why: String(s.why || ''), korea: Array.isArray(s.korea) ? s.korea.map(String).slice(0, 6) : [] }));
const links = new Map(news.flatMap((n) => [[n.id, n.link], [n.link, n.link]]));   // 번호(a12)로 적은 것을 주소로
b.sources = (Array.isArray(b.sources) ? b.sources : []).map((u) => links.get(u)).filter(Boolean).slice(0, 12);
b.watch = (Array.isArray(b.watch) ? b.watch : []).map(String).slice(0, 6);
b.risks = (Array.isArray(b.risks) ? b.risks : []).map(String).slice(0, 4);

// 숫자 대조: 글에 나온 "x%"·"xbp"가 market.json의 어떤 값(등락률·수준·bp·배율)과 맞아야 한다
const known = [];
(function walk(o) { for (const v of Object.values(o || {})) { if (typeof v === 'number') known.push(v); else if (v && typeof v === 'object') walk(v); } })({ market, s: stocks.stocks.map(({ d1, d5, d20, valueX }) => ({ d1, d5, d20, valueX })) });
const text = [b.headline, b.summary, b.us, b.macro, b.korea, ...b.usSectors.map((s) => s.why), ...b.watch, ...b.risks].join(' ');
const bad = [];
for (const m of text.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(%|bp|배)/g)) {
  const v = Math.abs(+m[1]), sg = /^[+-]/.test(m[1]) ? Math.sign(+m[1]) : 0;   // 부호를 붙여 썼으면 부호까지 맞아야 한다
  if (!known.some((k) => (!sg || !k || Math.sign(k) === sg) && (Math.abs(Math.abs(k) - v) <= 0.011 || (m[2] === '%' && Math.abs(Math.abs(k) - v) <= 0.051)))) bad.push(m[0]);
}
if (bad.length > 2) fail('market.json에 없는 숫자: ' + bad.join(', '));
if (first && !process.env.ALLOW_LATE && (first.day !== day || new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16) >= '08:50')) { console.log('::warning::재확인이 늦어 새벽 브리프를 그대로 둔다'); process.exit(0); }
if (first && picks.length < Math.min(10, first.picks.length)) { console.log('::warning::재확인 추천이 모자라 새벽 브리프를 그대로 둔다', picks.length); process.exit(0); }
// 피할 종목: 재확인 때 자료가 빠져도 새벽 목록은 남긴다
const avoid = [...new Map([...(Array.isArray(first?.avoid) ? first.avoid : []), ...(Array.isArray(stocks.avoid) ? stocks.avoid : [])].filter((x) => cand.has(x?.code)).map((x) => [x.code, { code: x.code, name: cand.get(x.code), why: String(x.why || '') }])).values()];
const out = { v: 1, day, generatedAt: new Date().toISOString(), model: process.env.MODEL || null, market, articles: news.length, bodies: read.read, filings: news.filter((x) => x.source === 'SEC 공시').length, filingsRead: news.filter((x) => x.full).length, ...(Array.isArray(stocks.earn) && { earn: stocks.earn.slice(0, 300) }), ...((stocks.avoid || first?.avoid) && { avoid }), preMarket: stocks.stocks.filter((x) => Number.isFinite(x.pre)).length, ...(first && { rev: 2, first: { at: first.generatedAt, picks: first.picks }, changed: picks.filter((c) => !first.picks.includes(c)), changeNote: honest(b.changeNote, [...marketNums, ...nums(stocks.stocks.map(({ news: _n, disc: _d, rep: _r, ...x }) => x)), ...stocks.stocks.flatMap((x) => [...(x.news || []), ...x.disc, ...x.rep]).flatMap((i) => inText((i.title + ' ' + (i.body || '')).replace(/(\d),(?=\d{3})/g, '$1')))]).slice(0, 400) }), stockItems: stocks.stocks.reduce((n, x) => n + (x.news || []).length + x.disc.length + x.rep.length, 0), unverified: bad, whyCut: cut, ...Object.fromEntries(['headline', 'summary', 'us', 'usSectors', 'macro', 'koreaBias', 'picks', 'pickWhy', 'pickNames', 'pickInfo', 'korea', 'watch', 'risks', 'sources'].map((k) => [k, b[k]])) };   // AI가 쓴 것은 이 칸만 옮긴다(날짜·시각·시장 숫자는 덮어쓸 수 없다)
fs.mkdirSync('brief', { recursive: true });
fs.writeFileSync(`brief/${day}.json`, JSON.stringify(out, null, 1));
fs.writeFileSync('brief-latest.json', JSON.stringify(out));
fs.writeFileSync('brief/index.json', JSON.stringify(fs.readdirSync('brief').filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => f.slice(0, 10))));
console.log('ok', day, 'unverified', bad.length, '이유에서 뺀 문장', cut.length, picks.map((c) => `${cand.get(c)} 호재${pickInfo[c]?.good.length} 주의${pickInfo[c]?.bad.length}`).join(' '));
