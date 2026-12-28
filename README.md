# autoinvest-news
투자마왕(개인 자동매매 앱)용 산업·정책 뉴스 분석. 평일 18:00 KST에 미국·국내 언론과 정부 기관 RSS의 제목·요약을 모아 Claude가 산업별 호재/악재(-2~+2)와 정책 위험을 판단한다.
기사 원문은 저장하지 않고, 분석 결과(요약·점수·근거 링크)만 `analysis/`와 `latest.json`에 남긴다. 투자 권유가 아니다.

## 모닝 브리프 (`morning.yml`)
자료 모으기(`fetch-market.js`, `fetch-news.js`, `fetch-stocks.js brief`) → AI가 `brief.json` 작성(쓰기 권한 없는 작업) → `validate-brief.js`가 숫자·출처 확인 → `brief-latest.json` → `score-picks.js`가 전날 추천 5종목을 후보 200개 평균과 견줘 `score/picks.json`에 기록.

## 회사 소식 (`company.yml`)
시가총액 1조 원 이상 294개 회사의 소식·수급을 `company/<코드>.json`에 남긴다. 출처: 다음 금융, DART, 한경 컨센서스. 호재·악재는 AI가 나누고, AI가 빠뜨린 것은 제목 낱말로 나눈다. 다음·구글 주소는 비공식이라 개인용으로만 쓴다.
