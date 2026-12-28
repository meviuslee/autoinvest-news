'use strict';
// 수집 스크립트가 같이 쓰는 것
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function text(url, headers = {}, tries = 3) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); 
      const b = Buffer.from(await r.arrayBuffer()), head = (r.headers.get('content-type') || '') + b.subarray(0, 600).toString('latin1');
      return new TextDecoder(/euc-kr|ks_c_5601|ms949|cp949/i.test(head) ? 'euc-kr' : 'utf-8').decode(b); }   // DART 거래소 공시는 옛 한글 인코딩
    catch (e) { if (i >= tries - 1) throw e; await sleep(1500 * (i + 1)); }
  }
}
const json = async (url, headers, tries) => JSON.parse(await text(url, headers, tries));
const daum = async (path) => { const j = await json('https://finance.daum.net' + path, { Referer: 'https://finance.daum.net/' }); if (!Array.isArray(j.data)) throw new Error('다음 금융 형식이 바뀜'); return j.data; };
// 여러 개를 n개씩 나란히. 한 개가 실패해도 나머지는 계속
async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) await fn(list[i++]); })); }
const kst = (t = Date.now()) => new Date(t + 9 * 3600e3).toISOString();           // KST 시각을 ISO 꼴 문자열로
const decode = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;|&#0?39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const r2 = (x, n = 2) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(n));
// 국내장이 끝난 날들(최근 것부터): 코스피 일별. 오늘은 16시가 지나야 끝난 날로 친다
async function closedDays(n = 10, now = Date.now()) {
  const k = kst(now), today = k.slice(0, 10), done = k.slice(11, 16) >= '16:00';
  return (await daum(`/api/market_index/days?page=1&perPage=${n + 2}&market=KOSPI&pagination=true`)).map((x) => ({ ...x, day: x.date.slice(0, 10) })).filter((x) => x.day < today || (done && x.day === today)).slice(0, n);
}
// AI가 읽을 글: 한 번에 읽을 수 있는 크기로 나눠 쓴다(한 줄 = 한 건, 줄은 자르지 않음). 쓴 파일 이름을 돌려준다
function chunks(fs, base, lines, max = 14000) {
  const files = []; let buf = [], len = 0;
  const flush = () => { if (!buf.length) return; const f = `work/${base}-${files.length + 1}.txt`; fs.writeFileSync(f, buf.join('\n') + '\n'); files.push(f); buf = []; len = 0; };
  for (const l of lines) { if (len + l.length > max) flush(); buf.push(l); len += l.length + 1; }
  flush(); return files;
}
module.exports = { UA, sleep, text, json, daum, pool, kst, decode, r2, closedDays, chunks };
