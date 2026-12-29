'use strict';
// 지난 브리프의 추천 채점(2026-12-30부터 순위 12개. avg·beat·n은 이어서 비교하려고 늘 1~5위만, 순위별 성적은 total.rank) → score/picks.json. 추천이 '아무거나 산 것'보다 나았는지만 본다(매매 결과와 따로).
//  · day:  09:10 → 11:00 (앱이 사고파는 시간). 5분봉 시작 가격끼리, 비용 빼지 않음
//  · 기준: 같은 시간 후보 200종목 평균(무작위로 골랐을 때 기대값)
// 09:05를 넘겨 만든 브리프는 결과를 보고 골랐을 수 있어 late로 표시하고 합계에서 뺀다. 이 결과는 아직 AI에게 보여 주지 않는다.
const fs = require('fs');
const L = require('./lib');
const F = 'score/picks.json';
(async () => {
  const st = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : { v: 1, days: [] };
  const closedList = (await L.closedDays(20)).map((x) => x.day), closed = new Set(closedList), done = new Set(st.days.map((x) => x.day));
  const todo = fs.readdirSync('brief').filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).map((f) => f.slice(0, 10)).filter((d) => closed.has(d) && !done.has(d));
  const briefs = todo.map((d) => JSON.parse(fs.readFileSync(`brief/${d}.json`, 'utf8'))).filter((b) => b.picks?.length);
  if (briefs.length) {
    const cand = new Set(JSON.parse(fs.readFileSync('scripts/kr-candidates.json', 'utf8')).map((x) => x.code));
    const list = JSON.parse(fs.readFileSync('scripts/kr-companies.json', 'utf8')).filter((x) => cand.has(x.code));
    const bars = new Map(), groups = [];
    for (let i = 0; i < list.length; i += 20) groups.push(list.slice(i, i + 20));
    await L.pool(groups, 3, async (g) => {
      const j = await L.json(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${g.map((x) => `${x.code}.${x.mk}`).join(',')}&range=1mo&interval=5m`);
      for (const r of j.spark.result) { const q = r.response?.[0], o = q?.indicators?.quote?.[0]; if (!q?.timestamp) continue;
        bars.set(r.symbol.slice(0, 6), new Map(q.timestamp.map((t, i) => [L.kst(t * 1000).slice(0, 16), o.close[i]]).filter((x) => x[1] > 0))); }
    });
    for (const b of briefs) {
      // spark는 종가만 준다: 09:05봉 종가 = 09:10 가격, 10:55봉 종가 = 11:00 가격
      const at = (m, ts) => { for (const t of ts) { const p = m?.get(`${b.day}T${t}`); if (p) return p; } return null; };   // 거래가 없던 봉은 비어 있어 바로 앞 봉을 쓴다
      const ret = (c) => { const m = bars.get(c), p = at(m, ['09:05', '09:00']), q = at(m, ['10:55', '10:50', '10:45', '10:40']); return p && q ? q / p - 1 : null; };
      const all = list.map((x) => ret(x.code)).filter((x) => x != null), avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
      if (all.length < list.length * 0.95) { console.error(b.day, '5분봉 부족', all.length); continue; }
      const picks = b.picks.map((c) => ({ code: c, name: b.pickNames?.[c] || c, r: L.r2(ret(c), 5) })), top = picks.slice(0, 5), got = top.filter((p) => p.r != null);
      if (picks.some((p) => p.r == null) && closedList.indexOf(b.day) < 5) { console.error(b.day, '추천 종목 가격이 빠져 다음에 다시'); continue; }   // 닷새가 지나도 없으면(거래정지 등) 있는 것만
      if (!got.length) continue;
      const base = avg(all);
      st.days.push({ day: b.day, late: L.kst(Date.parse(b.generatedAt)) > b.day + 'T09:05', picks, avg: L.r2(avg(got.map((p) => p.r)), 5), ...(b.first?.picks && { first: L.r2(avg(b.first.picks.slice(0, 5).map(ret).filter((r) => r != null)), 5) }), base: L.r2(base, 5), beat: got.filter((p) => p.r > base).length, n: got.length });
    }
  }
  st.days.sort((a, b) => (a.day < b.day ? -1 : 1));
  const ok = st.days.filter((d) => !d.late), sum = (k) => ok.reduce((s, d) => s + d[k], 0);
  st.total = ok.length ? { days: ok.length, n: sum('n'), beat: sum('beat'), avg: L.r2(sum('avg') / ok.length, 5), base: L.r2(sum('base') / ok.length, 5) } : { days: 0 };
  // 순위가 정말 뜻이 있는지: 순위마다 (그 종목 수익 − 그날 200종목 평균)의 평균. 순위제로 바꾼 날(추천 6개 이상)만
  const ranked = ok.filter((d) => d.picks.length > 5);
  st.total.rank = ranked.length ? Array.from({ length: 12 }, (_, i) => { const x = ranked.map((d) => (d.picks[i]?.r != null ? d.picks[i].r - d.base : null)).filter((v) => v != null); return { rank: i + 1, n: x.length, over: x.length ? L.r2(x.reduce((a, b) => a + b, 0) / x.length, 5) : null }; }) : [];
  fs.mkdirSync('score', { recursive: true });
  fs.writeFileSync(F, JSON.stringify(st, null, 1));
  console.log('추천 채점', JSON.stringify(st.total), st.days.map((d) => `${d.day}${d.late ? '(늦음)' : ''} ${d.avg}/${d.base} ${d.beat}/${d.n}`).join(' · '));
})().catch((e) => { console.error(e); process.exit(1); });
