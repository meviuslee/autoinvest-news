'use strict';
// AI가 쓴 work/brief.json을 밖으로 올리기 전에: 정해진 칸만 남기고, 기사 본문을 그대로 옮긴 문장(40자 넘게 같은 글)은 뺀다.
const fs = require('fs');
const KEEP = ['headline', 'summary', 'us', 'usSectors', 'macro', 'koreaBias', 'picks', 'korea', 'watch', 'risks', 'sources', 'changeNote'];
const flat = (s) => String(s).replace(/\s+/g, ' ');
const bodies = fs.readdirSync('work').filter((f) => /^body-.*\.txt$/.test(f)).map((f) => flat(fs.readFileSync('work/' + f, 'utf8'))).join('\n');
let cut = 0;
const copied = (q) => { const t = flat(q); for (let i = 0; i + 40 <= t.length; i += 5) if (bodies.includes(t.slice(i, i + 40))) return true; return false; };
const walk = (v) => {
  if (typeof v === 'string') return v.slice(0, 3000).replace(/\s*\((?:[adnrs]\d+[,·\s]*)+\)/g, '').split(/(?<=[.!?])\s+/).filter((q) => { const c = copied(q); if (c) cut++; return !c; }).join(' ');
  if (Array.isArray(v)) return v.slice(0, 40).map(walk);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [k.slice(0, 20), walk(x)]));
  return v;
};
const b = JSON.parse(fs.readFileSync('work/brief.json', 'utf8'));
fs.writeFileSync('work/brief.json', JSON.stringify(Object.fromEntries(KEEP.filter((k) => k in b).map((k) => [k, walk(b[k])]))));
console.log('본문과 같은 문장을 뺀 수', cut);
