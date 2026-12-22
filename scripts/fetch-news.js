'use strict';
// 오늘 분석할 기사 목록 만들기: 미국·국내 언론과 정부 기관 RSS에서 최근 36시간 기사 제목·요약·링크를 모아 work/news.json에 쓴다.
// 기사 원문은 저장소에 올리지 않는다(work/는 커밋하지 않음).
const fs = require('fs');
const FEEDS = [
  ['US', 'WSJ Markets', 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain'],
  ['US', 'MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories'],
  ['US', 'CNBC Top', 'https://www.cnbc.com/id/100003114/device/rss/rss.html'],
  ['US', 'CNBC Economy', 'https://www.cnbc.com/id/20910258/device/rss/rss.html'],
  ['US', 'CNBC Markets', 'https://www.cnbc.com/id/15839069/device/rss/rss.html'],
  ['US', 'Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml'],
  ['US', 'USTR', 'https://ustr.gov/rss.xml'],
  ['US', 'Treasury OFAC', 'https://home.treasury.gov/system/files/126/ofac.xml'],
  ['US', 'SEC', 'https://www.sec.gov/news/pressreleases.rss'],
  ['KR', '연합뉴스 경제', 'https://www.yna.co.kr/rss/economy.xml'],
  ['KR', '연합뉴스 정치', 'https://www.yna.co.kr/rss/politics.xml'],
  ['KR', '연합뉴스 산업', 'https://www.yna.co.kr/rss/industry.xml'],
  ['KR', '한국경제 경제', 'https://www.hankyung.com/feed/economy'],
  ['KR', '한국경제 증권', 'https://www.hankyung.com/feed/finance'],
  ['KR', '한국경제 산업', 'https://www.hankyung.com/feed/it'],
  ['KR', '기획재정부', 'https://www.moef.go.kr/com/detailRssTagService.do?bbsId=MOSFBBS_000000000028'],
];
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]) : ''; };
(async () => {
  const since = Date.now() - 36 * 3600e3, out = [], report = [];
  for (const [region, source, url] of FEEDS) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (autoinvest-news)' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) { report.push(`${source}: HTTP ${r.status}`); continue; }
      const xml = await r.text(); let n = 0;
      for (const it of xml.split(/<item[\s>]/).slice(1)) {
        const title = tag(it, 'title'), link = tag(it, 'link') || (it.match(/<guid[^>]*>([^<]+)/) || [])[1] || '';
        const date = Date.parse(tag(it, 'pubDate') || tag(it, 'dc:date') || '');
        if (!title || (date && date < since)) continue;
        out.push({ region, source, title, summary: tag(it, 'description').slice(0, 240), link: link.trim(), at: date ? new Date(date).toISOString() : null });
        if (++n >= 40) break;
      }
      report.push(`${source}: ${n}`);
    } catch (e) { report.push(`${source}: ${e.message}`); }
  }
  fs.mkdirSync('work', { recursive: true });
  fs.writeFileSync('work/news.json', JSON.stringify(out, null, 0));
  console.log(report.join('\n')); console.log('total', out.length, 'chars', JSON.stringify(out).length);
  if (out.length < 30) process.exit(1);   // 출처가 거의 다 막혔으면 분석하지 않는다
})();
