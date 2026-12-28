'use strict';
// 오늘 분석할 기사 목록 만들기: 미국·국내 언론과 정부 기관 RSS에서 직전 국내장 마감 뒤(적어도 36시간) 기사 제목·요약·링크를 모아 work/news.json에 쓴다.
// AI가 끝까지 읽을 수 있게 work/news-1.txt …에도 한 줄에 한 건씩 나눠 쓴다(번호 a1, a2 …). 다섯째 값은 출처별 최대 건수.
// 기사 원문은 저장소에 올리지 않는다(work/는 커밋하지 않음).
const fs = require('fs');
const L = require('./lib');
const FEEDS = [
  ['US', 'WSJ Markets', 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain'],
  ['US', 'MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories'],
  ['US', 'CNBC Top', 'https://www.cnbc.com/id/100003114/device/rss/rss.html'],
  ['US', 'CNBC Economy', 'https://www.cnbc.com/id/20910258/device/rss/rss.html'],
  ['US', 'CNBC Markets', 'https://www.cnbc.com/id/15839069/device/rss/rss.html'],
  ['US', 'Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml'],
  ['US', 'USTR', 'https://ustr.gov/rss.xml'],
  ['US', '백악관', 'https://www.whitehouse.gov/news/feed/', 10],
  ['US', 'CNBC Tech', 'https://www.cnbc.com/id/19854910/device/rss/rss.html'],
  ['US', 'Seeking Alpha', 'https://seekingalpha.com/market_currents.xml'],
  ['US', 'Yahoo 반도체', 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=NVDA,MU,AMD,TSM,AVGO,INTC&region=US&lang=en-US'],
  ['US', 'Yahoo 전기차·전력', 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=TSLA,ALB,FSLR,GEV,VST,CCJ&region=US&lang=en-US'],
  ['US', 'SEC', 'https://www.sec.gov/news/pressreleases.rss'],
  // 연합뉴스·매일경제는 'AI 활용 금지'라 뺐다(2026-12-28). 아래 세 곳은 본문까지 읽는다(fetch-body.js)
  ['KR', '아시아경제 증권', 'https://www.asiae.co.kr/rss/stock.htm'],
  ['KR', '아시아경제 산업', 'https://www.asiae.co.kr/rss/industry-IT.htm'],
  ['KR', '아시아경제 경제', 'https://www.asiae.co.kr/rss/economy.htm', 30],
  ['KR', '아시아경제 국제', 'https://www.asiae.co.kr/rss/world.htm', 30],
  ['KR', '파이낸셜뉴스 증권', 'https://www.fnnews.com/rss/r20/fn_realnews_stock.xml'],
  ['KR', '파이낸셜뉴스 산업', 'https://www.fnnews.com/rss/r20/fn_realnews_industry.xml'],
  ['KR', '파이낸셜뉴스 경제', 'https://www.fnnews.com/rss/r20/fn_realnews_economy.xml', 25],
  ['KR', '파이낸셜뉴스 국제', 'https://www.fnnews.com/rss/r20/fn_realnews_international.xml', 25],
  ['KR', '헤럴드경제 금융', 'https://biz.heraldcorp.com/rss/google/finance', 25],
  ['KR', '한국경제 경제', 'https://www.hankyung.com/feed/economy', 25],
  ['KR', '한국경제 증권', 'https://www.hankyung.com/feed/finance'],
  ['KR', '한국경제 산업', 'https://www.hankyung.com/feed/it'],
  ['KR', '한국경제 국제', 'https://www.hankyung.com/feed/international', 25],
  ['KR', '기획재정부', 'https://www.moef.go.kr/com/detailRssTagService.do?bbsId=MOSFBBS_000000000028'],
];
const decode = (s) => s.replace(/&(?:amp;)?#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]) : ''; };
(async () => {
  let since = Date.now() - 36 * 3600e3;
  try { since = Math.min(since, Date.parse((await L.closedDays(1))[0].day + 'T15:30:00+09:00')); } catch (e) { console.error('직전 거래일:', e.message); }
  const out = [], report = [], seen = new Set();
  for (const [region, source, url, cap = 40] of FEEDS) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (autoinvest-news)' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) { report.push(`${source}: HTTP ${r.status}`); continue; }
      const xml = await r.text(); let n = 0;
      for (const it of xml.split(/<item[\s>]/).slice(1)) {
        const title = tag(it, 'title'), link = tag(it, 'link') || (it.match(/<guid[^>]*>([^<]+)/) || [])[1] || '';
        const when = tag(it, 'pubDate') || tag(it, 'dc:date') || '', date = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(when.trim()) ? when.trim().slice(0, 16).replace(' ', 'T') + '+09:00' : when);   // 시간대가 없으면 한국 시각
        if (!title || (date && (date < since || date > Date.now() + 10 * 60e3))) continue;
        const same = title.replace(/\W|\s/g, '') ? title.replace(/[^0-9A-Za-z가-힣]/g, '').slice(0, 24) : title;   // 여러 피드에 같은 기사
        if (seen.has(same)) continue; seen.add(same);
        out.push({ id: 'a' + (out.length + 1), region, source, title, summary: tag(it, 'description').slice(0, 240), link: link.trim(), at: date ? new Date(date).toISOString() : null });
        if (++n >= cap) break;
      }
      report.push(`${source}: ${n}`);
    } catch (e) { report.push(`${source}: ${e.message}`); }
  }
  fs.mkdirSync('work', { recursive: true });
  fs.writeFileSync('work/news.json', JSON.stringify(out, null, 0));
  const files = L.chunks(fs, 'news', out.map((x) => `${x.id} [${x.region} ${x.source}${x.at ? ' ' + L.kst(Date.parse(x.at)).slice(5, 16).replace('T', ' ') : ''}] ${x.title}${x.summary && !x.summary.startsWith(x.title.slice(0, 20)) ? ' — ' + x.summary.slice(0, 160) : ''}`));
  console.log(report.join('\n')); console.log(files.join(' ')); console.log('total', out.length, 'chars', JSON.stringify(out).length);
  if (out.length < 30) process.exit(1);   // 출처가 거의 다 막혔으면 분석하지 않는다
})();
