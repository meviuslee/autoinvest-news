# autoinvest-news
투자마왕(개인 자동매매 앱)용 산업·정책 뉴스 분석. 평일 18:00 KST에 미국·국내 언론과 정부 기관 RSS의 제목·요약을 모아 Claude가 산업별 호재/악재(-2~+2)와 정책 위험을 판단한다.
기사 원문은 저장하지 않고, 분석 결과(요약·점수·근거 링크)만 `analysis/`와 `latest.json`에 남긴다. 투자 권유가 아니다.

## 모닝 브리프 (`morning.yml`)
자료 모으기(`fetch-market.js`, `fetch-news.js`, `fetch-stocks.js brief`) → AI가 `brief.json` 작성(쓰기 권한 없는 작업) → `validate-brief.js`가 숫자·출처 확인 → `brief-latest.json` → `score-picks.js`가 전날 추천 5종목을 후보 200개 평균과 견줘 `score/picks.json`에 기록.

- 본문: `fetch-body.js`가 AI 이용을 막지 않는 곳(아시아경제·파이낸셜뉴스·헤럴드경제·모틀리풀·백악관·연준·USTR·SEC)의 기사만 읽는다. 본문은 저장소·artifact에 남기지 않고, `clean-brief.js`가 베낀 문장을 뺀다. AI 이용을 금지한 언론사(연합뉴스·매일경제 등)는 쓰지 않고, 유료이거나 접근을 막은 곳(WSJ·CNBC·야후)은 RSS 제목·요약만 쓴다. 막은 것을 돌아가지 않는다.
- 미국 회사 공시: `fetch-sec.js`가 37개 회사의 8-K·6-K를 읽는다. 원문(www.sec.gov)은 연락처(Secrets의 `SEC_CONTACT`)를 밝혀야 열린다. 거절(403)되면 공시 목록(data.sec.gov)만 싣는다.
- 08:30 재확인: 새벽 브리프가 올라가면 `refresh.yml`이 08:30까지 기다렸다가 `morning.yml`을 한 번 더 부른다(`prompt-refresh.md`, `rev: 2`, 08:50 넘으면 버림).

## 회사 소식 (`company.yml`)
시가총액 1조 원 이상 294개 회사의 소식·수급을 `company/<코드>.json`에 남긴다. 출처: 다음 금융, DART, 한경 컨센서스. 호재·악재는 AI가 나누고, AI가 빠뜨린 것은 제목 낱말로 나눈다. 다음·구글 주소는 비공식이라 개인용으로만 쓴다.
