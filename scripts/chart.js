'use strict';
// 전날 차트. d: 일봉 최근 것부터 [{ tradePrice, openingPrice, highPrice, lowPrice, accTradeVolume }].
// 신호 정의는 2026-12-30 시험(시총 상위 300, 2020-09~2026-12)과 같다. 과열 = 다음 날 장중에 평균보다 덜 오른 것, 눌림 = 조금 나았던 것(차이는 작다)
function chart(d) {
  if (d.length < 61) return null;
  const C = (k) => d[k].tradePrice, ma = (n) => { let z = 0; for (let j = 0; j < n; j++) z += C(j); return z / n; };
  const cut = d.findIndex((x, j) => j + 1 < d.length && !(Math.abs(C(j) / C(j + 1) - 1) <= 0.31));   // 액면분할 등으로 값이 끊긴 곳
  if (cut >= 0 && cut < 60) return null;
  const { openingPrice: o, highPrice: h, lowPrice: l, tradePrice: c, accTradeVolume: v } = d[0], r = c / C(1) - 1, m20 = ma(20), m60 = ma(60);
  if (!(o > 0 && h >= l && l > 0 && v > 0)) return null;
  const past = d.slice(1, 21), usual = past.reduce((a, x) => a + x.accTradeVolume, 0) / 20, vx = usual > 0 ? v / usual : 0, top = (n) => Math.max(...d.slice(1, n + 1).map((x) => x.tradePrice)), sd = Math.sqrt(d.slice(0, 20).reduce((a, x) => a + (x.tradePrice - m20) ** 2, 0) / 20);
  let up = 0, dn = 0; for (let j = 0; j < 2; j++) { const z = C(j) - C(j + 1); if (z > 0) up += z; else dn -= z; }
  const hot = [r >= 0.1 && '급등', c / o >= 1.03 && vx >= 2 && '장대양봉', c > top(20) && vx >= 2 && '20일 신고가+거래량', d.length > 250 && (cut < 0 || cut >= 250) && c > top(250) && '52주 신고가', r >= 0.03 && h > l && (c - l) / (h - l) >= 0.9 && '고가 마감',
    c > m20 + 2 * sd && '볼린저 상단 돌파', h > l && (h - Math.max(o, c)) / (h - l) >= 0.6 && vx >= 1.5 && '긴 윗꼬리'].filter(Boolean);
  const dip = [c > m60 && dn > 0 && 100 * up / (up + dn) < 10 && '단기 과매도', c > m60 && m20 > m60 && C(0) < C(1) && C(1) < C(2) && C(2) < C(3) && '상승추세 3일 하락'].filter(Boolean);
  return { m20: +((c / m20 - 1) * 100).toFixed(2), m60: +((c / m60 - 1) * 100).toFixed(2), hot, dip };
}
module.exports = { chart };
if (require.main === module) {   // node scripts/chart.js → 스스로 점검
  const assert = require('assert'), bar = (c, o = c, h = Math.max(o, c), l = Math.min(o, c), v = 100) => ({ tradePrice: c, openingPrice: o, highPrice: h, lowPrice: l, accTradeVolume: v });
  const flat = Array.from({ length: 260 }, () => bar(100, 100, 101, 99));
  assert.deepEqual(chart(flat), { m20: 0, m60: 0, hot: [], dip: [] }); assert.equal(chart(flat.slice(0, 50)), null);
  assert.deepEqual(chart([bar(112, 101, 112, 101, 300), ...flat]).hot, ['급등', '장대양봉', '20일 신고가+거래량', '52주 신고가', '고가 마감', '볼린저 상단 돌파']);
  assert.deepEqual(chart([bar(100, 100, 106, 99, 200), ...flat]).hot, ['긴 윗꼬리']); assert.equal(chart([bar(50), ...flat]), null);
  assert.deepEqual(chart([bar(100), bar(100), bar(100), ...Array.from({ length: 80 }, () => bar(90))]).dip, []);
  const rise = Array.from({ length: 260 }, (_, i) => bar(200 - i * 0.5)); assert.deepEqual(chart([bar(197), bar(198), bar(199), ...rise]).dip, ['단기 과매도', '상승추세 3일 하락']);
  console.log('chart ok');
}
