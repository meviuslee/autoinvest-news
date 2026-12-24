'use strict';
// Claude가 쓴 work/analysis.json을 검사하고, 통과하면 analysis/<날짜>.json · latest.json · analysis/index.json으로 옮긴다.
const fs = require('fs');
const KR = ['반도체', '은행', '자동차', '건설', '증권', '철강', '에너지화학', '운송', '2차전지', '바이오', '소프트웨어', '화장품', '헬스케어', '중공업', '기계장비', '미디어', '생활소비재', '방산', '조선'];
const US = ['기술', '반도체', '금융', '에너지', '헬스케어', '산업재', '방산', '임의소비재', '필수소비재', '유틸리티', '소재', '통신'];
const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);   // KST-6시간: 06시 전 실행은 전날 저녁 분석으로 본다(예약이 자정을 넘겨 늦는 일이 잦음)
const fail = (m) => { console.error('검사 실패:', m); process.exit(1); };
let a; try { a = JSON.parse(fs.readFileSync('work/analysis.json', 'utf8')); } catch (e) { fail('JSON 아님: ' + e.message); }
if (typeof a.summary !== 'string' || a.summary.length < 20) fail('summary');
const url = (u) => typeof u === 'string' && /^https?:\/\//.test(u);
for (const [mk, names] of [['kr', KR], ['us', US]]) {
  const rows = a.sectors?.[mk];
  if (!Array.isArray(rows)) fail(`sectors.${mk}`);
  const got = new Set(rows.map((r) => r.name));
  for (const n of names) if (!got.has(n)) fail(`${mk} ${n} 없음`);
  for (const r of rows) {
    if (!names.includes(r.name)) fail(`${mk} 모르는 산업 ${r.name}`);
    if (![-2, -1, 0, 1, 2].includes(r.score)) fail(`${r.name} score`);
    if (typeof r.reason !== 'string') fail(`${r.name} reason`);
    r.sources = (r.sources || []).filter(url).slice(0, 3);
    r.risk = Array.isArray(r.risk) ? r.risk.filter((x) => typeof x === 'string').slice(0, 3) : [];
  }
}
a.policy = (Array.isArray(a.policy) ? a.policy : []).filter((p) => p && typeof p.title === 'string').slice(0, 8)
  .map((p) => ({ title: p.title, impact: String(p.impact || ''), sectors: Array.isArray(p.sectors) ? p.sectors.map(String).slice(0, 8) : [], sources: (p.sources || []).filter(url).slice(0, 3) }));
const news = JSON.parse(fs.readFileSync('work/news.json', 'utf8'));
const out = { v: 1, day, generatedAt: new Date().toISOString(), model: process.env.MODEL || null, articles: news.length,
  regions: { US: news.filter((n) => n.region === 'US').length, KR: news.filter((n) => n.region === 'KR').length }, summary: a.summary, sectors: a.sectors, policy: a.policy };
fs.mkdirSync('analysis', { recursive: true });
fs.writeFileSync(`analysis/${day}.json`, JSON.stringify(out, null, 1));
fs.writeFileSync('latest.json', JSON.stringify(out));
const idx = fs.readdirSync('analysis').filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => f.slice(0, 10));
fs.writeFileSync('analysis/index.json', JSON.stringify(idx));
console.log('ok', day, news.length);
