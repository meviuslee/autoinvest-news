'use strict';
// 피할 종목(2027-01-01 사용자 결정). 시험한 그대로만 쓴다(자동투자어플 docs/TOP5-LOG.md):
//  ① 잠정 실적을 낸 날 종가가 전날보다 3% 넘게 내린 종목은 20거래일 동안: 그 뒤 20일 평균보다 −1.5%p(2015~20, 2021~26 둘 다)
//  ② 외국인이 5일 동안 판 몫(순매수 ÷ 거래량)이 후보 가운데 가장 큰 10%: 그 뒤 5일 평균보다 −0.33%
const DROP = -0.03 - 1e-9, HOLD = 20, WORST = 0.1;
const md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
// hist: Map(code → { days: [{ date, close, vol }] 최근 것부터, frg: [{ date, n }] 최근 것부터 }), earnDays: Map(code → ['YYYY-MM-DD']) 또는 null, lastDay: 직전 거래일
function avoid(hist, earnDays, lastDay) {
  const why = new Map(), put = (c, t) => why.set(c, [...(why.get(c) || []), t]);
  for (const [c, dates] of earnDays || []) {
    const d = hist.get(c)?.days || [];
    if (d[0]?.date !== lastDay) continue;
    for (const day of [...dates].sort().reverse()) {
      const i = d.findIndex((r) => r.date === day), r = i >= 0 && i < HOLD && d[i + 1] ? d[i].close / d[i + 1].close - 1 : 0;
      if (r < DROP && r > -0.31) { put(c, `${md(day)} 실적을 내고 ${(-r * 100).toFixed(1)}% 내렸어요`); break; }   // 하루 −30%를 넘는 것은 액면분할 같은 가격 조정
    }
  }
  const flow = [], fresh = [...hist.values()].filter(({ frg: f }) => f[0]?.date === lastDay && f[0].n).length > hist.size / 2;   // 거의 다 0이면 아직 집계 전
  for (const [c, { days: d, frg: f }] of hist) {
    if (d[0]?.date !== lastDay || d.length < 5 || f.length < 5 || !f.slice(0, 5).every((r, i) => r.date === d[i].date) || f.slice(0, 5).some((r) => r.n == null)) continue;   // 같은 5일이 다 있을 때만
    const v = d.slice(0, 5).reduce((s, r) => s + r.vol, 0);
    if (v > 0) flow.push([c, f.slice(0, 5).reduce((s, r) => s + r.n, 0) / v]);
  }
  const ok = fresh && flow.length >= 100;
  if (ok) for (const [c, x] of flow.sort((a, b) => a[1] - b[1]).slice(0, Math.floor(flow.length * WORST))) if (x < 0) put(c, `외국인이 5일 동안 거래량의 ${(-x * 100).toFixed(0)}%만큼 팔았어요`);
  return { list: [...why].map(([code, t]) => ({ code, why: t.join(' · ') })), ok: { earn: !!earnDays, flow: ok } };
}
module.exports = { avoid };
if (require.main === module) {   // node scripts/avoid.js → 스스로 시험
  const assert = require('assert'), D = (i) => new Date(Date.parse('2026-12-30') - i * 864e5).toISOString().slice(0, 10);
  const mk = (drop, n) => ({ days: Array.from({ length: 30 }, (_, i) => ({ date: D(i), close: drop != null && i <= drop ? 96 : 100, vol: 1000 })), frg: Array.from({ length: 7 }, (_, i) => ({ date: D(i), n })) });
  const h = new Map(Array.from({ length: 100 }, (_, i) => [String(i).padStart(6, '0'), mk(null, i < 5 ? -200 - i : 10 + i)]));
  h.set('a', mk(19, 50)); h.set('b', mk(20, 50)); h.set('c', mk(3, 50)); h.set('d', { ...mk(3, -900), days: mk(3).days.slice(1) });
  const E = new Map([['a', [D(19)]], ['b', [D(20)]], ['c', [D(4)]], ['d', [D(3)]]]);
  const r = avoid(h, E, D(0)), m = new Map(r.list.map((x) => [x.code, x.why]));
  assert.match(m.get('a'), /4\.0% 내렸어요/, '20거래일 안'); assert(!m.has('b'), '20거래일이 지남'); assert(!m.has('c'), '실적 날에 내린 게 아님'); assert(!m.has('d'), '오늘 자료가 없음');
  assert.equal(r.list.filter((x) => /외국인/.test(x.why)).length, 5, '하위 10%여도 순매수면 넣지 않는다');
  assert.deepEqual(avoid(h, null, D(0)).ok, { earn: false, flow: true }); assert.equal(avoid(new Map([...h].slice(0, 50)), null, D(0)).list.length, 0, '자료가 모자라면 비운다');
  const z = new Map([...h].map(([c, x]) => [c, { ...x, frg: x.frg.map((r, i) => (i ? r : { ...r, n: 0 })) }])); assert.equal(avoid(z, null, D(0)).ok.flow, false, '마지막 날이 모두 0이면 집계 전');
  h.set('000000', { ...h.get('000000'), frg: h.get('000000').frg.map((r, i) => (i ? r : { ...r, n: 0 })) }); assert(avoid(h, null, D(0)).list.some((x) => x.code === '000000'), '하루만 0인 종목은 그대로 센다');
  console.log('avoid 통과');
}
