# 매일 수집 루틴 프롬프트 (v1.16 — 광고대행사 AE 미채택·당근 Greenhouse 소스 편입(오너 결정 2027-01-01). (v1.15 — 조건부 문구+인턴 미채택(오너 결정 2026-12-31). (v1.14 — 혼재 직무는 직접 만드는 업무 포함 시 채택·지원동기 에세이형 '사전 과제' 제외(오너 결정 2026-12-30). (v1.13 — 직무 분류·담당업무가 제목보다 우선(오너 결정 2026-12-26). (v1.12 — 기술 '운영' 직무는 빌더·D-0 발견 공고 미채택(오너 결정 2026-12-24). v1.11 — 대체 계약직·'운영' 직무 판정(오너 결정 2026-12-22)·cadence 는 남은 마감 기준(merge). v1.10 — 지역 제한 라벨은 확인 요청, 규칙에 한국 있으면 채택(오너 결정 2026-12-20). v1.9 — 조건부 문구 고용 형태·web3 해커톤 기준·사전과제 병기 표기(오너 결정 2026-12-19)·두들린 URL 정정. v1.8 — 사전코딩테스트는 과제 전형 제외(오너 결정 2026-12-18). v1.7 — 고용 형태·실무테스트·기획 직함·policy_raw 판정 기록(오너 결정 2026-12-17)·재등록 판정 보강(대표행 등장 전 종결 구 게시물). v1.6 — 직군 범위·ai_policy 표기 기준(오너 결정 2026-12-16)·재등록 구공고 가드(merge). v1.5 — 런 시작 동기화·push 실패 처리. v1.4 sources.json 단일 공급원·재방문 관측성. v1.3 파서·카나리 계층, v1.2 fetch-우선 아키텍처)

> 이 문서 하나로 매일의 수집 세션이 self-contained로 동작해야 한다.
> **소스의 URL·키워드·비용·상태·주의사항은 `collector/sources.json`이 단일 공급원이다.**
> v1.3까지 이 문서에 있던 소스 표는 폐기했다 — 퇴출 소스(github-hackathon·hackhq) 잔류와
> 실측 경로 드리프트(위비티 sw=AI→gp 스윕, 잡코리아 m→www GI_Read)로 sources.json과 어긋났다(2026-11-21).
> 소스를 추가·퇴출·변경할 때는 sources.json만 고친다. 이 문서는 순서·예산·판정·금지만 담는다.

## 0. 아키텍처 원칙 (v1.2)

**발견(후보 생성)은 fetch()로 = 브라우저 페이지 상한 미소모.**
브라우저 예산(상한 80페이지, 목표 ~40)은 상세 본문 추출(JS 렌더 필요)과 재방문 전용.

```
[T0 fetch 스윕] → 후보 풀 (0페이지, 2-3분)
       ↓ 프리스크린 (규칙 기반 1차 → LLM 회색대역만)
[T1 브라우저] → 상세 추출 + 재방문 (overdue 감사 기반)
```

## 0.5. 파서·카나리 사용 (v1.3)

소스별 파싱은 즉석 정규식 대신 `collector/parsers/*.mjs`에 맡긴다 — 역사적 함정 회피 규칙이
코드와 fixture 테스트로 굳어 있다. fetch는 여전히 루틴이 하고, 본문을 stdin으로 흘려 보낸다:

```
fetch 본문 | node collector/parsers/wevity.mjs list      # 전체리스트 gp 페이지
fetch 본문 | node collector/parsers/wevity.mjs detail    # 상세 gbn=view
fetch 본문 | node collector/parsers/jobkorea.mjs         # m검색 결과
fetch 본문 | node collector/parsers/devpost.mjs          # API JSON
fetch 본문 | node collector/parsers/daker.mjs            # API JSON
fetch 본문 | node collector/parsers/hn.mjs               # Who's hiring 스레드 확인
fetch 본문 | node collector/parsers/greeting.mjs         # 그리팅 ATS(무신사·컬리) openings
fetch 본문 | node collector/parsers/drivendata.mjs       # DrivenData 대회(섹션=상태)
fetch 본문 | node collector/parsers/aicrowd.mjs          # AIcrowd 챌린지(배지·상금)
fetch 본문 | node collector/parsers/onoffmix.mjs         # 온오프믹스 카테고리 이벤트
fetch 본문 | node collector/parsers/devto.mjs            # DEV 해커톤 캠프(신호)
node collector/kaggle_fetch.mjs 2                        # Kaggle 인증 fetch+파서(키 미노출)
```

- kaggle_fetch가 exit 2(자격 증명 없음)면 Kaggle만 건너뛰고 notes에 `KAGGLE: no-credentials`를 남긴다 — 런 중단 사유가 아니다.

- 파서가 `count 0` + note를 내면 조용히 넘기지 않는다 — 마크업 변경이나 fetch 붕괴일 수 있다.
- 수집 지표를 모아 밴드 검증: `node collector/canary.mjs '{"wevity-list-per-page":15,...}'`
  VIOLATION이면 run notes에 CANARY 줄 + sources.json watch 강등 후보 기록.
- 파서를 고칠 땐: fixture 갱신 → 테스트 케이스 추가 → `node --test collector/tests/*.test.mjs` 통과 → 커밋. (사고를 테스트로)

## 1. 갭 체크 (첫 동작)

0. `git pull --rebase --autostash origin main` — Actions 봇(news·readme·queue)과 PR 병합이 매일 main을 앞서 간다.
   실패(충돌·자격 증명)하면 수집을 시작하지 말고 오류를 노티로 남긴 뒤 종료한다.
1. `data/meta.json`의 `last_run` 확인. 오늘과 1일 차이 → 정상. 2일 이상 → lookback 확대 안내 노티.
2. `runs/`에 오늘 날짜 파일이 있으면 이미 실행: 한 줄 보고 후 종료.
3. `queue/`에 미소비 콜드스탠바이 파일(있으면)부터 처리한다 — Actions fetch-candidates가
   노트북 공백 동안 모아둔 후보다. 후보는 이번 런의 T0 결과와 같은 방식(채택/미채택 판정)으로
   소비하고, 소비한 날짜 파일만 지운다(`_ledger.json`은 관측 원장이니 절대 지우지 않는다).
4. 직전 `runs/*.json` notes의 "다음 우선순위 후보"가 있으면 이번 런에서 먼저 처리.

## 2. T0: fetch 스윕 (0페이지, 매일)

`collector/sources.json`의 `T0_fetch_daily`를 위에서부터 순서대로. **status가 `retired`인 소스는 건너뛴다**
(표에 남아 있어도). 소스별 URL·파라미터·주의는 sources.json 각 항목의 note가 정확하다.

**규칙**: fetch 결과를 통째로 컨텍스트에 넣지 말고 **코드로 파싱해서 후보 목록만** 추출 (JSON.parse/정규식).
구글뉴스류는 제목 정규화 중복제거 필수.

## 3. 프리스크린 (규칙 기반 1차)

후보 제목+발행처+날짜로:
- **화이트리스트**: 해커톤/공모전/대외활동/사전과제/경진대회/챌린지/hackathon/contest/challenge/prize/bounty
- **블랙리스트**: 부트캠프 광고/코드잉/코드잇/국비지원 (씽유·올콘 광고 다수)
- 통과 → 상세 추출 대기 (T1) · 회색대역 → 예산 잔여 시 재검토, 아니면 skip
- **컷은 '제외'가 아닌 '우선순위 하향'** — false negative 방지

## 4. T1: 브라우저 수집 (목표 ~40페이지, 상한 80)

`sources.json`의 `T1_browser_daily` 순서대로. 채용 3소스(원티드·점핏·잡코리아)는 매일,
이벤트 상세는 T0에서 발견한 신규만 방문한다. 잡코리아 상세 경로(2026-11-17 확정):
`www.jobkorea.co.kr/Recruit/GI_Read/{gno}` 렌더 후 JD 전문은 '상세 모집 요약' iframe 내부 —
`page.frames()` 순회로 읽는다(메인 innerText만 읽으면 전부 누락). fetch 경로는
`GI_Read_Comt_Ifrm?Gno={id}`에 user-agent(Chrome)+referer 헤더. 종결 실측은 m GI_Read 상단
'마감' 표시 또는 지원정보 '마감되었습니다'.

### 재방문 큐 (v1.4 개정 — 관측성 기반)

1. 런 시작 시 `node collector/overdue.mjs`를 돌린다 — 케이던스 초과 항목이
   **detail_needed**(wanted·greeting·jumpit·seed·manual 등 리스트 커버 밖)와
   **list_covered**(wevity·jobkorea·devpost·daker — 매일 리스트/API 스윕이 관측)로 갈려 나온다.
2. **detail_needed 초과부터 우선 처리** (fetch 가능 경로 우선: 원티드 `/api/v4/jobs/{id}`,
   그리팅 ATS SSR diff). 상태·마감·정책 문구 변화만 본다.
3. **news.json 단서 연동**: `data/news.json`(읽기 전용) 최근 3일 항목에서 추적 중 기업·공고명과
   교차하는 정책 뉴스가 있으면 해당 공고를 이번 런 재방문 최상단으로 승격 — cadence 대기 없이
   당일 재방문한다 (올리브영 '코테 대신 AI 과제' 보도 파도를 구조화한 절차, 2026-11-21 신설).
   뉴스 제목만으로 채택·변경 판정 금지 — 원문(공고·보도) 확인 후 evidence로.
4. **list_covered 항목은 리스트 스윕으로 확인한 것으로 친다**: 위비티 배지 스냅·잡코리아 검색
   노출·Devpost open 리스트·daker 상태에서 관측된 id는 이번 run 파일의 `checked` 배열에 기록한다:
   `"checked": [{"id": "wevity:111204-...", "via": "list-sweep", "note": "D-1 배지 생존"}]`
   → merge.mjs가 `last_checked`를 갱신하고 changelog에 감사를 남긴다. via는
   `list-sweep | search-exposure | api | detail` 중 하나.
5. 강제 병합이 필요하면(매처가 못 잡는 중복) `data/dedupe_overrides.json`에
   `{"postings": [{"dup": "...", "rep": "..."}]}` 형태로 추가 — 매일의 dedupe 재계산에도 살아남는다.
6. cadence: `daily`(D-7) / `every3d` / `weekly` — merge가 마감일에서 재계산한다. 3회 연속 fetch 실패 → status: gone.

### 매너

- 로그인 강제 skip. robots 존중. 소스당 연속 요청 휴식. 차단(캡차/403) → 소스 즉시 중단, 노티 기록.

## 5. T2: 주간 로테이션

`sources.json`의 `T2_weekly`(status: active만). **토요일에 실행한다. 단 직전 7일간 T2 실행이
없었다면(미실행 토요일 만회) 요일 무관 다음 런에서 실행** — 2026-11-14 토요일 공백으로
T2 소스가 2주 무관측된 사례 방지.

## 6. T3: 월간 (매월 1일)

- HN Who's Hiring 스레드 전체 파싱 (Algolia API) — 개시 지연 시 다음 런으로.
- **소스 성과 리포**: 채택 실적은 `source_family` 기준으로 집계한다(collector/sources_family.mjs —
  events의 source 분열값은 normalize가 정규 패밀리로 모은다). 하위 소스 퇴출(retired)·watch.
- **새 소스 탐사**: robots.txt/sitemap/feed 자동 탐지 → 오너 승인 후 sources.json 편입.

## 7. 분류 (맥락 판정, 규칙)

포함 조건: **전형 절차에 과제/사전과제가 존재**하는 것만.

**직군 범위 (2026-12-16 오너 결정 — 빌더 중심)**: 채택 대상은 과제물을 직접 만드는 직군 = 개발·데이터/AI·QA·보안·DevOps·디자인/아트(Art Director·Technical Art 포함)·프로덕트(PM·PO·기획)·마케팅/콘텐츠(PD·영상 포함). **코퍼레이트 직무는 AI 과제 명시 여부와 무관하게 미채택**: BD·제휴(Partnerships)·투자/M&A·경영전략·법무·회계/재무/공시·HR(인재개발 포함)·홍보(PR)·안전·통역/로컬라이제이션·일반 운영·IT 지원·시설·비서. 키워드 검색으로 발견한 공고에도 같이 적용한다(기존 행 소급 삭제는 하지 않음). 제목과 실제 직무가 어긋나면(예: 제목은 '사업기획·마케팅' 인데 플랫폼 직무 분류는 '영업/CS' 이고 담당업무가 영업 지원 중심) **플랫폼 직무 분류·담당업무를 제목보다 우선**한다(네이버 클라우드 B2B 마케팅 '지원' 체험형 인턴 선례 — 미채택, 2026-12-26 오너 결정). 담당업무가 빌더·코퍼레이트 혼재면(예: 전사전략본부 AX Strategist — 'AI 전환 과제 정의·경영진 보고' + 'AI Agent·업무 자동화 솔루션 구현') **직접 만드는 업무(구현·개발·제작)가 포함되면 채택**, 전략·보고·조율만이면 미채택한다(어댑트 AX 선례, 2026-12-30 오너 결정). 전 직군 공통 과제 전형 스윕(컬리·크래프톤형)에서 코퍼레이트 직무가 관측되면 채택하지 않고 run notes 에 `회사명: 코퍼레이트 직무 N건 과제 전형(미수집)` 으로만 남긴다. 애매한 직무는 채택하지 말고 needs_review 로 보고한다.

**판정 보충 (2026-12-17 오너 결정)**: ① **고용 형태·기간은 제외 사유가 아니다** — 일용직·단기 알바·계약직·인턴도 과제 전형이 명시적이면 채택(컬리 일용직·크래프톤 계약직·맨파워코리아 4개월 단기알바 선례). NC 선례의 '조건부 문구 + 단기계약직 = 미채택'은 조건부 문구에만 적용한다. **조건부 문구('추가될 수 있음'·'필요 시')는 정규직·계약직(1년 등 기간제 포함)이면 채택, 단기계약직(수개월)·일용직·단기 알바·**인턴**이면 미채택**(2026-12-19 오너 결정 — 컴투스 UI/UX 디자이너 계약직·NC 빌드 관리 PM 계약직 선례. 조건부 문구+인턴 미채택: 올리브인터내셔널 틱톡샵 마케팅 인턴 선례, 2026-12-31 오너 결정. 과제 전형이 **명시적**인 인턴은 v1.7 ① 그대로 채택). 기간이 정해지지 않은 대체 계약직(예: '휴직자 휴직 일정에 따라 상이')은 단기계약직으로 본다. 직무명이 '~운영'(콘텐츠 운영·서비스 운영)이고 기획·제작을 직접 하지 않으면 코퍼레이트 '일반 운영'으로 미채택(NC 퍼플 라운지 계약직 선례, 2026-12-22 오너 결정). 단 **기술 직무는 명칭에 '운영'이 있어도 시스템 기획·인프라 설계 등 설계·구축이 핵심이면 빌더 직군(DevOps 계열)로 채택**(SOOP 방송 송출 시스템 기획/VOD QC 선례, 2026-12-24 오너 결정) — '운영' 제외는 비기술적 콘텐츠·서비스 운영에만 적용한다.

**마감 당일(D-0) 발견 공고(2026-12-24 오너 결정)**: 마감일이 정해져 있고 발견 당일이 마감인 공고는 실질 지원이 불가하므로 미채택한다(이벤트의 '실질 참여 불가' 기준과 대칭 — 점핏 페이타랩 QA 선례). 단 '채용 시 마감'·상시채용·마감 연장·재등록 공고는 채택한다. ② **실무테스트**(직무 과제물을 만들어 제출·평가하는 시험)는 과제 전형이다(assignment_type `test`). 필기·인적성·객관식 시험은 제외. **사전코딩테스트**(온라인·자동채점 코딩 시험, 메일 링크형 포함)도 과제 전형이 아니다 — 산출물을 제출·평가하는 전형만 대상이다(올리브영 개발 5건 선례, 2026-12-18 오너 결정). 단 시험의 대상 자체가 AI 활용인 'AI 코딩테스트'는 required 로 채택(컬리 선례). '(코딩테스트/사전과제)' 처럼 사전과제가 병기된 표기는 사전과제가 있는 것으로 채택(카카오엔터프라이즈 DB Engineer 선례). '사전 과제' 라는 명칭이라도 내용이 **지원동기 에세이**처럼 직무 산출물이 아닌 것은 과제 전형이 아니다(그림 머신비전 SE 선례 — 미채택, 2026-12-30 오너 결정). 광고대행사 **AE(영업·계정 관리)** 직함은 코퍼레이트(영업)로 미채택 — 마케팅 직군으로 채택하는 역할은 기획·콘텐츠를 직접 만드는 것(플래너·PD·디자이너·크리에이티브)으로 한정한다(마스몬스터 디지털 마케팅 AE 선례, 2027-01-01 오너 결정). ③ **상품기획·브랜드기획 등 '기획' 직함은 기획 직군으로 채택**(컬리 상품기획 MD 선례). 순수 구매·물류·영업(BD)·제휴는 미채택.

| ai_policy | 판정 |
|---|---|
| required | AI 활용/과제/바이브 코딩/AI agent 제작이 **전형·과제의** 일부 |
| allowed_graded | **과제에서** AI 사용 허용 + 프롬프트·과정 제출/평가 |
| allowed | **과제/전형에서** AI 사용 가능 언급 |
| banned | **과제** AI 사용 금지/적발 시 탈락 |
| unspecified | 과제는 있으나 **과제의 AI 규칙** 언급 없음 |

**ai_policy 는 과제(전형) 자체의 AI 규칙만 표기한다 (2026-12-16 오너 결정).** 직무 요건·우대사항·조직 문화로서의 AI 도구 언급('AI 코딩 도구 활용 경험 요구·우대', 'AI 를 핵심 개발 파트너로')은 ai_policy 를 바꾸지 않는다 — unspecified 유지, evidence 원문만 보존. 같은 열의 값은 한 가지 의미여야 한다(과제 AI 허용 필터가 '직무 스킬 요구'와 섞이지 않게). **policy_raw 는 판정 기록이다** — evidence 인용이 판정보다 짧아도(예: '프롬프트 제출 요구 없음') policy_raw 가 '명시적 허용'이면 allowed 로 유지한다(시드 컬리·토스: 12-17 잘못된 재표기 → 복원). 재판정은 policy_raw·evidence 를 함께 읽는다.

**재등록 구 공고 (merge 가드, 2026-12-16)**: 마감 후 새 gno·ix 로 재등록된 공고가 대표행일 때 구 gno 는 그림자행이 된다. merge 는 재등록 구 공고 — 마감일이 대표행보다 이르거나 **대표행이 처음 관측된 날(당일 포함) 전에 이미 닫힌** 그림자행 — 로 들어온 갱신(종결·구 마감일·evidence)을 대표행으로 흘리지 않고 그 행에 보관하고(run 로그 `merge: 재등록 구공고 … 그림자행에 보관`), dedupe 도 이 행을 확인 날짜 합산·정책 승격에서 제외한다. 종결 보고에 대표행이 빠져 있으면 이 가드가 막은 것이다 — 대표행은 자기 소스(m GI_Read D-N)로 판정한다.

이벤트: ai_usage required(AI 주제)/allowed/banned/unknown. banned는 기록만.
**해커톤 채택 기준(2026-12-19 오너 결정)**: '만들어 제출하는 참여 기회'이고 AI 사용이 금지되지 않았으면 채택해 ai_usage 로 표기한다. web3 중심 해커톤은 **AI 에이전트 트랙·태그가 있을 때만** 채택(ai_usage unknown, note 에 'web3 중심·가상/현장·상금 형태' — DoraHacks Stellar Hacks 선례). 참여에 특정 체인·지갑을 요구하고 AI 각도가 없는 순수 web3 은 미채택.
**지역 제한 라벨 판정(2026-12-20 오너 결정)**: 'Only specific countries/territories' 같은 라벨은 실격 사유가 아니라 **확인 요청**이다 — 공식 규칙의 Eligible Countries 에 **한국이 명시되면 채택**(evidence 에 규칙 URL·확인일을 남긴다: Nebius AI Builder Hackathon 선례), 한국이 빠져 있거나 목록 자체가 없으면 미채택. 'Students only·All countries' 는 그대로 채택(GIL 선례).
행사 유형: hackathon / competition / contest / meetup / conference / workshop.
행사는 '참여 기회'로 수집 — 무료 공개 행사 우선, 유료도 가격과 함께 기록.

근거 문장 1개 evidence.quote로 필수. evidence는 **배열**: postings는
`[{ "quote": "…", "field": "policy|assignment|research" }]`, events는 `["…"]`.
애매하면 needs_review. validate가 문자열 evidence를 잡아 커밋을 잠근다.

## 8. 산출물 + 검증 + 커밋

`runs/YYYY-MM-DD.json`(postings·events·checked·sources·notes) → `node collector/merge.mjs runs/…` →
`node collector/validate.mjs` → exit 0 시만 git push. merge가 evidence·positions 배열을 정규화한다.
push가 non-fast-forward로 거부되면 `git pull --rebase --autostash origin main` 후 validate를 다시 돌리고 한 번 더 push한다.
그래도 실패하면 커밋을 로컬에 둔 채 오류를 노티로 남긴다 — main 외 브랜치로 우회 push 금지.
watchdog(04:30 KST)이 2일 무갱신을 잡으면 `collector/watchdog.mjs` 진단이 이슈에 붙는다(검증 잠금·push 이탈·소스 차단·루틴 미도착).
기존 데이터 정리가 필요하면 `node collector/normalize.mjs`(멱등).

## 9. 하지 않는 것

- platforms.json 수정 금지 (사람 큐레이션)
- news.json 수정 금지 (news는 `collector/fetch_news.py` 담당)
- history 편집/삭제 금지 (append만)
- golden_cases.json 임의 수정 금지
- 원문 전문 저장 금지 · fetch 결과 통째 로그 금지 (파싱 후 요약만)
