'use strict';
// Claude가 쓴 work/brief.json 검사 → brief/<날짜>.json · brief-latest.json · brief/index.json
// 글 속 퍼센트·bp 숫자는 work/market.json에 있는 값이어야 한다(지어낸 숫자 차단).
const fs = require('fs');
const KR = ['반도체', '은행', '자동차', '건설', '증권', '철강', '에너지화학', '운송', '2차전지', '바이오', '소프트웨어', '화장품', '헬스케어', '중공업', '기계장비', '미디어', '생활소비재', '방산', '조선'];
const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const fail = (m) => { console.error('검사 실패:', m); process.exit(1); };
let b; try { b = JSON.parse(fs.readFileSync('work/brief.json', 'utf8')); } catch (e) { fail('JSON 아님: ' + e.message); }
const market = JSON.parse(fs.readFileSync('work/market.json', 'utf8'));
const news = JSON.parse(fs.readFileSync('work/news.json', 'utf8'));
const str = (x, min = 1) => typeof x === 'string' && x.length >= min;
for (const k of ['headline', 'summary', 'us', 'macro', 'korea']) if (!str(b[k], k === 'headline' ? 5 : 20)) fail(k);
if (!b.koreaBias || typeof b.koreaBias !== 'object') fail('koreaBias');
for (const n of KR) if (![-1, 0, 1].includes(b.koreaBias[n])) fail(`koreaBias ${n}`);
// picks: 후보 목록에 있는 종목만, 중복 없이 최대 5개(코드 문자열 배열로 정리, 이유는 pickWhy)
const cand = new Map(JSON.parse(fs.readFileSync('scripts/kr-candidates.json', 'utf8')).map((x) => [x.code, x.name]));
const picks = [], pickWhy = {};
for (const x of Array.isArray(b.picks) ? b.picks : []) { const c = String(x?.code ?? x); if (cand.has(c) && !picks.includes(c) && picks.length < 5) { picks.push(c); pickWhy[c] = String(x?.why || ''); } }
b.picks = picks; b.pickWhy = pickWhy; b.pickNames = Object.fromEntries(picks.map((c) => [c, cand.get(c)])); delete b.focus;
const syms = new Set(market.etf.map((e) => e.sym));
b.usSectors = (Array.isArray(b.usSectors) ? b.usSectors : []).filter((s) => s && syms.has(s.sym)).slice(0, 8)
  .map((s) => ({ sym: s.sym, view: String(s.view || ''), why: String(s.why || ''), korea: Array.isArray(s.korea) ? s.korea.map(String).slice(0, 6) : [] }));
const links = new Set(news.map((n) => n.link));
b.sources = (Array.isArray(b.sources) ? b.sources : []).filter((u) => links.has(u)).slice(0, 12);
b.watch = (Array.isArray(b.watch) ? b.watch : []).map(String).slice(0, 6);
b.risks = (Array.isArray(b.risks) ? b.risks : []).map(String).slice(0, 4);

// 숫자 대조: 글에 나온 "x%"·"xbp"가 market.json의 어떤 값(등락률·수준·bp·배율)과 맞아야 한다
const known = [];
(function walk(o) { for (const v of Object.values(o)) { if (typeof v === 'number') known.push(v); else if (v && typeof v === 'object') walk(v); } })(market);
const text = [b.headline, b.summary, b.us, b.macro, b.korea, ...b.usSectors.map((s) => s.why), ...b.watch, ...b.risks].join(' ');
const bad = [];
for (const m of text.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(%|bp|배)/g)) {
  const v = Math.abs(+m[1]);
  if (!known.some((k) => Math.abs(Math.abs(k) - v) <= 0.011 || (m[2] === '%' && Math.abs(Math.abs(k) - v) <= 0.051))) bad.push(m[0]);
}
if (bad.length > 2) fail('market.json에 없는 숫자: ' + bad.join(', '));
const out = { v: 1, day, generatedAt: new Date().toISOString(), model: process.env.MODEL || null, market, articles: news.length, unverified: bad, ...b };
fs.mkdirSync('brief', { recursive: true });
fs.writeFileSync(`brief/${day}.json`, JSON.stringify(out, null, 1));
fs.writeFileSync('brief-latest.json', JSON.stringify(out));
fs.writeFileSync('brief/index.json', JSON.stringify(fs.readdirSync('brief').filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => f.slice(0, 10))));
console.log('ok', day, 'unverified', bad.length);
