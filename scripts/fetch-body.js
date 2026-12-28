'use strict';
// 기사 본문 읽기. 본문을 AI가 읽어도 되는 곳만: 접근을 막지 않고, AI 활용을 금지하지 않은 언론사와 정부 기관.
//  · 연합뉴스·매일경제·뉴스1·연합인포맥스·머니투데이·서울경제: 기사마다 'AI 활용 금지'라고 적혀 있어 쓰지 않는다. CNBC·야후·WSJ: 접근을 막거나 유료라 제목만.
//  · 새 곳을 더할 때는 robots.txt와 기사 아래 저작권 글을 먼저 본다. 기사에 금지 문구가 보이면 아래 BAN이 한 번 더 거른다.
// → work/body-*.txt (AI만 읽고, 올리는 자료(artifact)에도 저장소에도 넣지 않는다), work/body-nums.json (숫자 확인용: 본문에 나온 숫자와 종목만)
const fs = require('fs');
const L = require('./lib');
const SITES = [   // [주소, 본문이 시작하는 곳]
  [/^view\.asiae\.co\.kr$/, /itemprop="articleBody"/], [/^www\.fnnews\.com$/, /class="article-view__body"/], [/^biz\.heraldcorp\.com$/, /id="articleText"/],
  [/^www\.fool\.com$/, /class="article-body/], [/^www\.whitehouse\.gov$/, /class="entry-content/], [/^www\.federalreserve\.gov$/, /id="article"/], [/^ustr\.gov$/, /class="field--name-body|class="field field--name-body/], [/^www\.sec\.gov$/, /class="[^"]*field--name-body/],
];
const BAN = /(?:재배포|전재|저작권|복제).{0,80}(?:AI|인공지능).{0,24}(?:금지|불허|불가|금합|금하)|(?:AI|인공지능)\s*(?:학습|활용|데이터).{0,16}(?:금지|불허|불가|금합|금하)/;
const HOT = /금리|연준|FOMC|환율|관세|수출|반도체|HBM|AI|배터리|2차전지|원전|방산|조선|수주|계약|실적|영업이익|목표가|승인|임상|인수|합병|유가|규제|chip|semiconductor|tariff|Fed|earnings|guidance|export/gi;
const MAX = 90, LEN = 1500;
const cand = JSON.parse(fs.readFileSync('scripts/kr-candidates.json', 'utf8')).filter((x) => x.name.length > 1);
const site = (u) => { try { const h = new URL(u); return h.protocol === 'https:' ? SITES.find(([re]) => re.test(h.host)) : null; } catch { return null; } };
function body(html, start) {
  const h = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<figure[\s\S]*?<\/figure>|<figcaption[\s\S]*?<\/figcaption>|<div class="article-view__related"[\s\S]*?<\/div>\s*<\/div>|<aside[\s\S]*?<\/aside>/gi, ' ');
  if (BAN.test(L.decode(h))) return null;
  const i = h.search(start); if (i < 0) return '';
  const part = h.slice(h.indexOf('>', i) + 1).split(/<\/article>|class="[^"]*(?:copyright|reporter|related|article_end|recommend|profile-card)/i)[0];
  const p = [...part.matchAll(/<p[\s>][\s\S]*?<\/p>/g)].map((m) => L.decode(m[0])).filter((s) => s.length > 20);
  const t = p.join(' ').length > 300 ? p.join(' ') : L.decode(part);
  return t.replace(/(\S.{0,30}?) \1 close 증권정보 [\s\S]{0,600}?전 종목 시세 보기/g, '$1').slice(0, LEN);   // 아시아경제가 종목 이름마다 끼워 넣는 시세 상자
}
(async () => {
  const news = JSON.parse(fs.readFileSync('work/news.json', 'utf8')), t0 = Date.now();
  const list = news.map((x) => ({ ...x, site: site(x.link), codes: cand.filter((c) => (x.title + ' ' + x.summary).includes(c.name)).map((c) => c.code) })).filter((x) => x.site)
    .map((x) => ({ ...x, score: Math.min(x.codes.length, 2) * 3 + Math.min((x.title.match(HOT) || []).length, 3) * 2 - (/봉사|기부|후원|나눔|이벤트|분배금|협약|캠페인|채용|수상|\[인사|\[부고|포토/.test(x.title) ? 6 : 0) + (/백악관|Reserve|USTR|SEC/.test(x.source) ? 3 : 0) }))
    .sort((a, b) => b.score - a.score || (a.at < b.at ? 1 : -1)).slice(0, MAX);
  const n = { ok: 0, ban: 0, fail: 0 }, lines = [], nums = {};
  await L.pool(list, 6, async (x) => {
    if (Date.now() - t0 > 100e3) return;   // 오래 걸리면 받은 데까지만
    try {
      const t = body(await L.text(x.link, {}, 1), x.site[1]);
      if (t === null) { n.ban++; return; }
      if (t.length < 150) { n.fail++; return; }
      n.ok++; x.text = t;
      const codes = cand.filter((c) => (x.title + ' ' + t).includes(c.name)).map((c) => c.code);
      if (codes.length) nums[x.id] = { codes, nums: [...new Set([...t.replace(/(\d),(?=\d{3})/g, '$1').matchAll(/\d+(?:\.\d+)?/g)].map((m) => +m[0]))].slice(0, 80) };
    } catch { n.fail++; }
  });
  for (const x of list) if (x.text) lines.push(`${x.id} [${x.region} ${x.source}] ${x.title} || ${x.text}`);
  const files = L.chunks(fs, 'body', lines);
  fs.writeFileSync('work/body-nums.json', JSON.stringify({ read: n.ok, nums }));
  console.log('본문', JSON.stringify(n), '고른 기사', list.length, '글자', lines.join('').length, `${Math.round((Date.now() - t0) / 1000)}초`, files.join(' '));
})().catch((e) => { console.error(e); process.exit(1); });
