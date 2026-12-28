'use strict';
// 종목별 소식 파일(company/<코드>.json). 앱에서 종목을 누르면 이 파일을 받아 호재·악재·수급을 보여 준다.
// node scripts/company.js todo  → 아직 분류하지 않은 소식만 work/label-*.txt로 (work/stocks.json은 fetch-stocks.js company가 만든다)
// node scripts/company.js build → work/labels.json(AI 분류) + 예전 분류로 company/*.json을 쓴다. AI 분류가 없으면 제목 낱말로 나눈다(by: 'word')
const fs = require('fs');
const L = require('./lib');
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const data = read('work/stocks.json', null);
if (!data) { console.error('work/stocks.json이 없음'); process.exit(1); }
const items = (x) => [...(x.news || []).map((i) => ['뉴스', i]), ...x.disc.map((i) => ['공시', i]), ...x.rep.map((i) => ['리포트', i])];
const old = new Map(data.stocks.flatMap((x) => (read(`company/${x.code}.json`, {}).items || []).filter((i) => i.by === 'ai').map((i) => [x.code + i.link, i.k])));
const GOOD = /수주|공급계약|목표가.{0,12}(↑|상향|올려)|상향|최대 실적|사상 최대|흑자|호실적|어닝 서프라이즈|허가|승인|소각|신고가|급등|강세|순매수|매수 추천|수혜/;
const BAD = /목표가.{0,12}(↓|하향|낮)|하향|적자|부진|쇼크|급락|약세|소송|제재|과징금|중대재해|사고|강등|유상증자|자기주식 ?처분|리콜|해킹|압수수색|순매도|상장폐지|거래정지/;
const word = (t) => (BAD.test(t) ? -1 : GOOD.test(t) && !/기재정정/.test(t) ? 1 : 0);

if (process.argv[2] === 'todo') {
  const lines = data.stocks.flatMap((x) => items(x).filter(([, i]) => !old.has(x.code + i.link)).map(([, i]) => `${i.id} ${x.code} ${x.name} [${i.at.slice(5)} ${i.src}] ${i.title}${i.body ? ' — ' + i.body.slice(0, 160) : i.sum ? ' — ' + i.sum.slice(0, 120) : ''}`));
  fs.rmSync('work/labels.json', { force: true });
  const files = L.chunks(fs, 'label', lines);
  fs.writeFileSync('work/files.txt', files.join('\n') + '\n');
  console.log('새로 분류할 소식', lines.length, '파일', files.length);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `count=${lines.length}\n`);
} else {
  const lab = read('work/labels.json', null), ok = lab && typeof lab === 'object' && !Array.isArray(lab);
  const n = { ai: 0, word: 0, good: 0, bad: 0 };
  fs.mkdirSync('company', { recursive: true });
  for (const x of data.stocks) {
    const list = items(x).map(([kind, i]) => {
      const kept = old.get(x.code + i.link), mine = ok && [1, 0, -1].includes(lab[i.id]), ai = mine || kept !== undefined, k = kept !== undefined ? kept : mine ? lab[i.id] : word(i.title);   // AI가 빠뜨린 것은 낱말로 나누고 다음에 다시 맡긴다
      n[ai ? 'ai' : 'word']++; if (k > 0) n.good++; if (k < 0) n.bad++;
      return { kind, k, by: ai ? 'ai' : 'word', title: i.title, src: i.src, at: i.at, link: i.link, ...(i.body && /계약금액/.test(i.body) && { body: i.body }), ...(i.target && { target: i.target }) };
    }).sort((a, b) => (a.at < b.at ? 1 : -1));
    const { code, name, day, close, d1, d5, d20, value, valueX, frg, inst, frg5, inst5 } = x;
    fs.writeFileSync(`company/${code}.json`, JSON.stringify({ v: 1, code, name, at: data.at, since: data.since.slice(0, 10), newsOk: x.news !== null, discOk: !data.errors['공시'], stat: d1 == null ? null : { day, close, d1, d5, d20, value, valueX, frg, inst, frg5, inst5 }, items: list }));
  }
  console.log('종목', data.stocks.length, JSON.stringify(n));
}
