# 🎯 AEO Readiness Checker — 무료 AI 검색 준비도 진단기 + $29 Fix Pack

서버비 $0으로 돌아가는 **단일 파일 정적 웹 도구**입니다. `index.html` 하나에 HTML·CSS·JS·영/한 사전이 전부 들어 있어 GitHub Pages, Cloudflare Pages, Vercel, 심지어 로컬 파일로 열어도 그대로 동작합니다. 외부 CDN·폰트·라이브러리 요청이 없습니다.

- **진단기**: `index.html` (영문 기본, 한국어 전환, 브라우저 언어 자동 감지)
- **검증**: `tests/run-tests.mjs` — **751개 검증 항목 전부 통과**
- **판매 퍼널**: 같은 페이지 안 `#fix-pack` 섹션 + Gumroad 결제 CTA (`https://odongho.gumroad.com/l/aeo-fix-pack`, UTM 자동 부착·새 탭 열기)
- **리드마그넷($0 퍼널)**: 진단기 본페이지의 `#fix-pack` 섹션(Fix Pack 결제 버튼 바로 아래), 진단 리포트 하단, EN/KO 가이드 말미 CTA(Fix Pack 앞)에 무료 15항목 AEO 체크리스트(영·한, $0) 링크 — `https://odongho.gumroad.com/l/aeo-checklist`. UTM과 `gumroad_click { location: checklist_lead_magnet }` + `checklist_click { location: checker|report|guide_en|guide_ko }`로 위치별 클릭을 집계합니다.

> GitHub Pages에 게시되어 있습니다: `https://odongho132.github.io/aeo-checker/`. $29 AEO Fix Pack은 Gumroad(`https://odongho.gumroad.com/l/aeo-fix-pack`)에 공개되어 있고, 페이지의 결제 CTA가 이 상품에 연결되어 있습니다.

---

## 1. 왜 이 제품인가 — 차별화 지점

영어권에는 이미 무료 AEO 진단기(Insytical, LLMsTxtReady, TofuBofu 등)와 $29 안팎의 일회성 리포트(GEO-Audit 등)가 여럿 있습니다. **영문 일반 진단기만으로는 차별화가 어렵습니다.** 이 MVP는 세 가지로 비켜 갑니다.

1. **한국어 100% + 영어, 한 화면에서 전환.** UI 문구·리포트·액션·FAQ·체크리스트·생성기 placeholder까지 전부 이중 언어 사전(`I18N.en` / `I18N.ko`)으로 관리합니다. 한쪽에만 키가 있으면 테스트가 실패합니다(키 개수·placeholder 일치 검사).
2. **한국 검색 크롤러를 점수에 포함.** 글로벌 6종(GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended, Bingbot)에 더해 **네이버 Yeti, 카카오 kakaotalk-scrap, 다음 Daumoa**를 실제로 검사합니다. Bingbot은 Copilot·DuckDuckGo가 답하는 Bing 색인의 크롤러입니다. 네이버 Yeti 차단은 6점(크롤러 항목의 1/5)을 잃고, "한국 검색에 잡히지 않는다"고 리포트에 명시됩니다.
3. **이중언어 사이트 진단.** `hreflang` 교차 링크와 JSON-LD `inLanguage`를 읽어 언어 신호를 채점하고, 한영 사이트에 필요한 수정안을 액션 1번으로 올립니다. $29 Fix Pack도 "한국어/영문 맞춤 llms.txt·JSON-LD"로 포지셔닝했습니다.

부수 효과로, 한국어 본문은 단어 수 대신 **문자 수(약 900자)** 기준을 함께 적용해 "한국어 페이지가 얇아서 0점"이 되는 오판을 줄였습니다.

---

## 2. 무엇이 들어 있나

```
products/aeo-checker/
├── index.html            # 진단기 전체 (HTML+CSS+JS+영/한 사전, 단일 파일)
├── robots.txt            # 이 사이트의 AI 크롤러 규칙 (자기 자신도 통과)
├── llms.txt              # 이 사이트의 llms.txt (자기 자신도 통과)
├── sitemap.xml           # en / ko / x-default hreflang 포함
├── og.png                # 1200×630 소셜 카드
├── .nojekyll             # GitHub Pages가 파일을 그대로 서빙하도록
├── README.md
└── tests/run-tests.mjs   # jsdom 자동화 테스트 751개
```

> `tests/run-tests.mjs`는 **복사본이 아니라 배포될 `index.html` 자체를 jsdom에 로드**해서 검사합니다. 로직과 화면이 따로 검증되는 일이 없습니다.

---

## 3. 동작 방식

### 3-1. 입력 4가지

| 탭 | 내용 |
|---|---|
| **Check a URL** | 브라우저가 페이지와 `/robots.txt`, `/llms.txt`를 직접 가져옵니다. CORS로 막히면 실패를 숨기지 않고, ①HTML 붙여넣기로 원클릭 전환 ②페이지 열기 ③robots.txt 열기 버튼을 보여 줍니다. 제3자 프록시로 URL을 몰래 보내지 않습니다. 직접 만든 프록시는 "고급"에 선택적으로 넣을 수 있습니다(`{url}` 템플릿 또는 접두사). |
| **Paste your code** | HTML / robots.txt / llms.txt를 붙여넣거나 파일로 선택. 빈 칸은 "파일 없음"으로 계산합니다. 확인하지 못한 파일은 옆의 **"확인 불가" 체크박스**로 표시하면 0점 실패 대신 Unknown으로 처리되어 확정 점수에서 빠지고 가능 범위에만 반영됩니다. |
| **Try a sample** | 4개 완성 세트(영문 SaaS, 영문 이커머스, 한인 병원, 한영 커머스)를 한 번에 불러옵니다. |
| **Quick checklist** | 코드를 볼 수 없는 사장님용. 12개 항목 체크로 추정 점수(자기신고, 크롤링 아님)를 냅니다. |

### 3-2. 채점 — 4개 항목 25개 검사, 100점

| 항목 | 배점 | 검사 |
|---|---|---|
| AI crawler access | 30 | GPTBot·OAI-SearchBot·ClaudeBot·PerplexityBot·Google-Extended·Bingbot 각 4점(명시 Allow 4 / 와일드카드 기본 허용 3 / 차단 0) + 한국 크롤러 묶음 6점(3종 모두 허용 6 / robots.txt 없음 5 / Yeti 차단 0 / 일부 차단 3) |
| llms.txt (선택 사항) | 10 | 존재 2, H1 이름 2, `>` 요약 2, H2 섹션 2, 설명 붙은 링크 2(부분 1). 아직 제안 단계의 선택 신호로 가볍게 반영합니다 — Google은 Google AI 검색에 llms.txt가 필요하지 않다고 밝혔고, 페이지 문구도 이를 과장하지 않습니다. |
| Structured data | 30 | 유효 JSON-LD 8, Organization/WebSite 6, 페이지 유형 7, FAQPage/HowTo 5, 필수 필드 4(부분 2) |
| Answer-first content | 30 | H1 하나 5, 질문형 H2 5(부분 2), 메타 설명 5(부분 2), canonical 4, 직접 답변 문단 5(부분 2), 본문 분량 2, lang+제목 2, hreflang/inLanguage 2 |

- **robots.txt 파서**: 주석 제거, 연속 `User-agent` 묶음, `*` 와일드카드, `$` 앵커, **최장 일치 우선**, 동점이면 Allow 우선, 대소문자 무시, 빈 `Disallow:`는 차단 없음, `Sitemap` 수집. (RFC 9309 방식)
- **JSON-LD 파서**: `@graph` 평탄화, 배열 `@type` 정규화(`https://schema.org/Product` → `Product`), 깨진 JSON은 별도 집계, 유형별 필수 필드 검증.
- **누락 입력 처리**: robots.txt나 HTML을 아예 주지 않으면 해당 항목은 "미검사"가 되고, 점수는 **확인된 항목의 배점 합으로 재정규화**합니다(예: HTML만 주면 60점 만점 → 100점 환산). 리포트에 "4개 항목 중 2개로 채점"이라고 표시됩니다.
- **Unknown(확인 불가)과 점수 범위**: 붙여넣기 화면에서 robots.txt·llms.txt 옆 "확인 불가"를 체크하거나, URL 검사에서 `/robots.txt`·`/llms.txt` 요청이 404가 아닌 이유(CORS·네트워크·5xx)로 실패하면 해당 검사는 `Fail (0점)`이 아니라 **`Unknown / 확인 불가`**가 됩니다. 이때 리포트는 확정 점수와 가능 범위를 함께 표시하고, 게이지 바로 아래에 **확인된 항목 기준 비율**을 붙입니다: `확인된 60점 중 60점 (가능 범위 60~100점)` — 확정 점수는 확인한 항목에서 얻은 점수이고(확인 불가 항목은 0점 처리), 범위의 상한은 확인 불가 항목이 모두 통과했을 때의 최대치입니다. 확인 불가 항목은 회수 가능 점수 액션에서 제외되고, 대신 "직접 확인해야 할 항목" 박스에 무엇을 열어볼지 적어 줍니다. 404는 서버가 확인해 준 "파일 없음"이므로 그대로 0점 실패로 계산합니다. 확인 불가 항목이 하나라도 있으면 A 등급은 B로 제한됩니다.
- **등급**: 90+ A · 75–89 B · 55–74 C · 35–54 D · 34 이하 E. **한 항목이라도 Fail이면 90점이어도 A를 주지 않습니다**(B로 제한) — "준비 완료"라고 말하면서 빨간 실패가 함께 보이는 모순을 막기 위한 규칙입니다.

### 3-3. 결과 리포트

- 원형 게이지 + 등급 + 점수, 항목별 Pass/Warn/Fail/Unknown(확인 불가) 카드(체크마다 근거 문장), 확인 불가 항목이 있으면 게이지 아래 `확인된 60점 중 60점 (가능 범위 60~100점)` 캡션과 `확정 / 100 (가능 범위 low~high)` 문구, "직접 확인해야 할 항목" 박스, 회수 가능 점수 순으로 정렬된 **액션 리스트**, `llms.txt` 초안 생성기, JSON-LD 템플릿 생성기(Organization/WebSite/SoftwareApplication/Product/LocalBusiness/FAQPage/HowTo), 리포트 복사·다운로드, 그리고 리포트 하단의 Fix Pack CTA.
- 생성기는 붙여넣은 페이지의 제목·설명·H2 질문·canonical·inLanguage를 그대로 재료로 씁니다. 생성된 `llms.txt`는 다시 파서에 넣으면 10/10이 나오도록 테스트로 고정했습니다.

---

## 4. 샘플 4종 — 실제 계산된 점수

점수는 코드에 박아 둔 숫자가 아니라 **제품의 채점 로직이 계산한 값**이며, 테스트가 이 값을 고정합니다.

| 샘플 | 언어 | 점수 | 등급 | 보여 주는 것 |
|---|---|---|---|---|
| Northwind Analytics (B2B SaaS) | EN | **100** | A | 만점 기준선: 모든 봇 명시 허용, 완성된 llms.txt, @graph 스키마, 질문형 H2 |
| Harbor Supply Co. (이커머스) | EN | **53** | D | GPTBot·Google-Extended 차단, llms.txt 없음, `offers` 빠진 Product, H1 2개 |
| LA 한인내과 (동네 병원) | KO | **29** | E | robots/llms/스키마 전무, 메타 설명·canonical 없음, 본문 얇음 |
| 고담커머스 (한영 커머스) | KO | **92** | B | 스키마·llms.txt는 탄탄하지만 **네이버 Yeti 차단**(6점)과 Bingbot 기본 허용(1점)으로 92점, 액션 1번이 "Yeti 허용" |

자기 자신도 진단합니다: `index.html` + `robots.txt` + `llms.txt` → **100/100 (A)**. 테스트가 이 상태를 계속 강제하므로, 페이지를 고치다 AEO 신호를 깨면 테스트가 먼저 알려 줍니다.

---

## 5. 테스트

```bash
# 이 워크스페이스에서
/workspace/.tools/node/bin/node products/aeo-checker/tests/run-tests.mjs

# 일반 환경에서는 jsdom 설치 후
npm i -D jsdom
node tests/run-tests.mjs
```

**결과: 751 assertions, 실패 0.** (`ALL TESTS PASSED`)

| 구간 | 검증 내용 |
|---|---|
| 0–1. 부팅·i18n | `window.AEO` 노출, **영/한 사전 키 개수·placeholder 일치**, 빈 번역 없음, 언어 전환 시 H1·리포트·샘플·FAQ 재렌더, localStorage 저장, `?lang=ko` 오버라이드, `html lang` |
| 1b. 배점·문구 | 가중치 30/10/30/30 합 100, llms.txt 선택 사항·Google 언급·10점 문구(en/ko), 정적 배지·JSON-LD FAQ의 옛 20점 문구 제거 |
| 2. robots 파서 | 그룹 묶음, 주석, `*`/`$`, 최장 일치, Allow 동점 우선, 대소문자, 빈 Disallow, Sitemap |
| 3. 크롤러 | 글로벌 6종(Bingbot 포함) 명시 허용 30점, 차단 감점, 로봇 없음 23점, **한국 3종 묶음(6/5/3/0)**, Yeti 차단 시 Fail, 0~30 경계 |
| 4. HTML 분석 | title/description/canonical/lang, H1·H2·질문 비율, script/style 제외 단어수, @graph, 깨진 JSON, 필수 필드 누락, hreflang·inLanguage, 요약 문단 선택, noindex |
| 5. llms.txt | 만점 구조, 없는 파일, H1 누락, 설명 없는 링크, BOM, Optional 섹션 |
| 6. 점수 | 샘플 100/53/29/92, 미검사 재정규화(60점 만점→100), 빈 입력 null, **90점+Fail → B 제한**, 액션 정렬·상한, 등급 경계 10종, 60회 랜덤 조합 0~100 |
| 6c. Unknown | HTML만 + 확인 불가 2개 → 확정 60, 범위 60~100, **확인 항목 기준 캡션 60 / 60·35 / 70·aria 라벨**, 확인 불가 검사 12개(0점·액션 제외), 부분 확인 불가 35~65, A→B 제한, en/ko 범위·캡션 문구·수동 확인 박스·텍스트 리포트, 확인 불가만 있는 입력은 점수 null |
| 7. 체크리스트 | 항목별 배점 합 30/10/30/30, 전부/전무/일부 |
| 8. 생성기 | llms.txt **재파싱 10/10**, 대괄호 이스케이프, 7개 스키마 유형 필수 필드, 가격 문자열, 한국어 fallback 질문 |
| 9. 보안 | 악성 HTML/llms.txt 투입 시 `<script>`·`<img onerror>`·`<svg onload>`·`javascript:` 미실행, 속성 따옴표 이스케이프, 마크다운 링크 탈출 차단 |
| 10. UI | 탭 4개, 샘플 클릭 → 게이지 100, 카드 4·체크 25, 언어 전환 후 리포트 유지, 체크리스트 22점, 빈 붙여넣기 에러, 스키마 유형 변경, 확인 불가 체크박스 → 60점·범위 60~100·게이지 캡션 60 / 60·확인 불가 12개·수동 확인 박스, Clear 시 체크박스 해제, Gumroad CTA 연결(URL·UTM·새 탭·pending 해제), 테마 저장, 라벨/aria/skip link, 외부 요청 0 |
| 10b. Gumroad 문구 | 배포 페이지에 `3 business days`·`영업일 3일` 잔존 없음, en/ko 납기 문구 48시간, 즉시 제공 블록(인테이크 안내·템플릿 ZIP), 14일 수정 라운드, 렌더된 Fix Pack 카드의 두 시점 소제목·48시간 표기·`Right now, in the ZIP` |
| 11. 자기 진단 | 배포 페이지 100점, H1 1개, 질문형 H2, 메타 설명 길이, hreflang, FAQPage |
| 11b–12. URL | URL 정규화, **fetch 스텁으로 성공 경로(93점, 404는 확인된 파일 없음)·CORS 실패 경로·잘못된 URL** 검증, 실패 시 리포트를 만들지 않고 붙여넣기로 전환, **robots.txt만 CORS 차단 시 70점·범위 70~100·확인 불가 7개** |

---

## 6. 배포 (GitHub Pages, 서버비 $0)

```bash
# 1) 저장소 준비 (아직 실행하지 않음 — 승인 후)
cd products/aeo-checker
git init -b main
git add index.html robots.txt llms.txt sitemap.xml og.png .nojekyll README.md tests
git commit -m "AEO Readiness Checker: free bilingual AEO audit + Fix Pack funnel"

# 2) 공개 저장소로 푸시
gh repo create aeo-checker --public --source=. --remote=origin --push

# 3) Pages 켜기 (main 브랜치 루트)
gh api "repos/odongho132/aeo-checker/pages" -X Post -f "source[branch]=main" -f "source[path]=/" || true
```

- 주소: `https://<아이디>.github.io/aeo-checker/` (`.nojekyll` 덕분에 `_` 파일도 그대로 서빙)
- **배포 전에 바꿀 곳** (지금은 `odongho132` 기준으로 채워 둠):
  `CONFIG.siteUrl`, `<link rel="canonical">`, `hreflang` 3줄, `og:url`, `og:image`, `twitter:image`, `sitemap.xml`의 `loc`, `robots.txt`의 `Sitemap`, `llms.txt`의 링크.
- Cloudflare Pages를 쓰면 빌드 명령 없이 루트 디렉터리만 지정하면 됩니다(무료, 커스텀 도메인·한국 CDN 유리).

---

## 7. Gumroad 등록 키트 ($29)

### 상품 정보

| 항목 | 값 |
|---|---|
| **Title** | AEO Fix Pack — Bilingual llms.txt, JSON-LD & AI Search Audit (EN/KO) |
| **가격** | **$29** (one-time, no subscription) |
| **카테고리/태그** | Business · Marketing / `aeo`, `llms.txt`, `geo`, `schema`, `json-ld`, `korean`, `bilingual`, `ai-search` |
| **커버 이미지** | `og.png` (1200×630) |
| **상품 유형** | Digital product + "Content" 탭에 구매 후 안내를 넣는 반자동 서비스 |
| **상품 URL** | `https://odongho.gumroad.com/l/aeo-fix-pack` (공개됨 · 진단기 CTA 연결 완료) |

### 설명 (영문 초안)

> **Get cited by ChatGPT, Perplexity and Naver — in English and Korean.**
>
> You already ran the free checker. This pack is the human version: I read your site, your competitors and the questions your buyers ask AI, then hand you the files that make you quotable.
>
> **What you get right now, in the ZIP**
> - Intake guide (PDF, EN + KO): the 10-minute pass, the 48-hour timeline and the limits in plain words
> - `llms.txt` templates in English and Korean, the `robots.txt` AI-crawler block, six JSON-LD templates and the `hreflang` snippet
>
> **What arrives by email within 48 hours**
> - Custom `llms.txt` written from your real pages, in English **and** Korean
> - JSON-LD bundle: Organization / LocalBusiness or Product / FAQPage / HowTo, with `hreflang` and `inLanguage` set
> - Competitor prompt audit: 20 buying questions, who gets cited today, and why
> - Prioritized fix plan ordered by impact, with copy-paste snippets
> - One revision round within 14 days
>
> **Who it is for:** bilingual English/Korean businesses — 한인 병원·로펌·식당, 한국 SaaS·커머스 — that need to show up in both ChatGPT answers and Naver.
>
> Not sure where you stand? Run the free 0–100 checker first: `https://<your-pages-url>/`

### 설명 (국문 초안)

> **ChatGPT·Perplexity·네이버 답변에 인용되도록, 영문과 국문 두 언어로.**
>
> 무료 진단기로 점수는 확인하셨습니다. 이 팩은 그 점수를 실제 파일로 바꿔 드리는 사람 감사입니다.
>
> **결제하면 바로 받는 것 (ZIP)**
> - 인테이크 안내 PDF (영·한): 10분 준비 요령, 48시간 일정, 한계를 쉬운 말로
> - `llms.txt` 영·한 템플릿, `robots.txt` AI 크롤러 블록, JSON-LD 6종 템플릿, `hreflang` 스니펫
>
> **48시간 안에 이메일로 받는 것**
> - 실제 페이지를 기반으로 쓴 맞춤 `llms.txt` (영문·국문)
> - JSON-LD 묶음: Organization / LocalBusiness·Product / FAQPage / HowTo + `hreflang`·`inLanguage`
> - 경쟁 프롬프트 감사: 구매 질문 20개, 지금 누가 인용되는지, 왜인지
> - 효과 순서 우선순위 수정 계획 + 복사해 쓰는 코드 조각
> - 14일 내 1회 수정 라운드
>
> **이런 분께:** 한인 병원·로펌·식당, 한국 SaaS·커머스처럼 영어권과 한국어권 고객을 동시에 상대하는 비즈니스.
>
> 먼저 무료 진단기로 현재 점수를 확인하세요: `https://<your-pages-url>/`

### 구매 후 안내 (Gumroad Content 탭에 붙일 문구)

> 1) 결제하면 바로 템플릿 ZIP과 인테이크 안내 PDF를 받습니다.
> 2) 결제 영수증 메일에 회신으로 **사이트 URL**을 보내 주세요.
> 3) 함께 알려 주세요: ① 주력 고객 언어(영/한) ② 고객이 가장 많이 묻는 질문 3개 ③ 목표 지역(예: LA 코리아타운, 서울).
> 4) 회신 후 48시간 안에 `llms.txt`, `schema.jsonld`, `fix-plan.md`, `prompt-audit.md` 4개 파일로 보내 드립니다.
> 5) 14일 안에 한 번, 수정 요청을 반영해 다시 보내 드립니다.

### 수수료 (2026-12 확인)

- Gumroad 직접 판매: **10% + $0.50** 플랫폼 수수료 + 카드 처리 **2.9% + $0.30** → $29 판매 시 실수령 약 **$24.46** (약 15.7% 총 비용). Discover 마켓 경유 판매는 30% 정액(처리비 포함).
- 월 $20,000 초과 시 이후 직접 판매분은 5% + $0.50로 자동 인하.
- Gumroad가 판매세(VAT)의 merchant of record 역할을 합니다.

### 판매 전 체크리스트

- [ ] Gumroad 계정 + 지급(payout) 설정
- [ ] $29 가격, 통화 USD, "no subscription" 문구 확인
- [ ] 커버 `og.png` 업로드, 설명(영/한) 붙여넣기
- [ ] Content 탭에 구매 후 안내 + 인테이크 질문 3개
- [ ] 환불 정책 문구: "디지털 산출물 특성상 작업 착수 전 24시간 내 전액 환불, 착수 후에는 수정 라운드로 대응"
- [ ] 무료 진단기 URL을 설명 첫 문단과 `llms.txt`에 기입
- [x] **Gumroad URL을 `CONFIG.gumroadUrl`에 넣고** CTA 활성화 → 실제 클릭·결제 페이지 확인 (`https://odongho.gumroad.com/l/aeo-fix-pack`)

---

## 8. 설정 지점 (`index.html`의 `CONFIG`)

```js
const CONFIG = {
  siteUrl: 'https://odongho132.github.io/aeo-checker/',
  gumroadUrl: 'https://odongho.gumroad.com/l/aeo-fix-pack', // ← 연결된 Gumroad 상품 URL. 비우면 CTA가 "연결되지 않음" 상태로 잠깁니다.
  checklistUrl: 'https://odongho.gumroad.com/l/aeo-checklist', // ← 무료 체크리스트($0) 링크. 비우면 리포트의 체크리스트 줄이 사라집니다.
  utmCampaign: 'utm_source=aeo_checker&utm_medium=cta',
  requestTimeoutMs: 12000
};
```

현재 `gumroadUrl`에는 공개된 $29 AEO Fix Pack인 `https://odongho.gumroad.com/l/aeo-fix-pack`이 들어 있어 CTA가 바로 결제 페이지로 이동합니다 — `target="_blank"`, `rel="noopener noreferrer"`, UTM(`utm_source=aeo_checker&utm_medium=cta`)이 자동으로 붙고, 테스트가 이 연결 상태를 검사합니다. 값을 비우면 CTA는 `#gumroad-placeholder`로 돌아가고 클릭 시 "Gumroad 링크가 연결되어 있지 않아 결제가 닫혀 있습니다"라고 안내하는 **가짜 결제 버튼을 만들지 않기 위한 의도적 상태**로 잠깁니다.

`checklistUrl`은 무료 체크리스트 상품(`https://odongho.gumroad.com/l/aeo-checklist`)입니다. 무료 진단 → $29로 바로 점프하지 않도록 세 곳에 중간 단계로 둡니다. (1) 정적 HTML의 `#fix-pack` 섹션, Fix Pack 결제 버튼 바로 아래 `#fp-checklist` 문단 — `utm_medium=checker`, `data-checklist-location="checker"` (자바스크립트 없이 크롤러·추출기가 읽는 바이트에 그대로 들어 있습니다). (2) 진단 결과 화면의 "한국어 AEO 수정 가이드" 줄 바로 아래 — `utm_medium=report`, `data-checklist-location="report"`. (3) `guide-en.html`·`guide-ko.html` 말미 CTA의 Fix Pack 블록 앞 — `utm_medium=guide_en`·`utm_medium=guide_ko`. 모두 `data-track-location="checklist_lead_magnet"`으로 `gumroad_click { location: checklist_lead_magnet }`를 보내고, 이어서 `checklist_click { location: <위치> }`를 보냅니다. $29 CTA가 들어 있는 `.report-cta` 줄과는 분리해 두어 두 클릭이 서로 다른 이벤트로 집계됩니다.

---

## 9. 정직한 한계

- **URL 검사는 브라우저 CORS에 종속됩니다.** 대부분의 사이트는 교차 출처 읽기를 막으므로 URL 모드는 실패할 수 있습니다. 이때 검사기는 실패를 그대로 알리고 **HTML 붙여넣기 1클릭 전환**을 제공합니다. 제3자 프록시를 기본값으로 쓰지 않는 것은 URL 유출과 신뢰 문제 때문이며, 원하면 "고급"에 본인 프록시를 넣을 수 있습니다.
- **자바스크립트를 실행하지 않습니다.** CSR 사이트는 빈 껍데기를 진단하게 되므로 붙여넣기 모드에서 렌더링된 HTML을 넣어야 합니다.
- **순위를 보장하지 않습니다.** 준비도 검사이지 인용 추적기가 아닙니다. 같은 질문에도 모델·시점·출처에 따라 답이 달라집니다.
- **실제 크롤링 여부는 알 수 없습니다.** robots.txt 규칙 해석과 파일 존재 여부만 봅니다.
- **한국어 본문 분량**은 단어 수 대신 약 900자 기준을 함께 씁니다(근사치).
- **한국 크롤러 점수**는 한국어 고객을 상대할 때만 의미가 있습니다. 영어권만 상대하는 사이트는 이 6점을 손해로 볼 필요가 없습니다(리포트 문구에도 명시).
- **llms.txt는 아직 선택 실험입니다.** Google은 Google AI 검색에 필요하지 않다고 밝혔고, 어느 AI 기업도 반드시 읽는다고 약속하지 않았습니다. 그래서 배점을 10점으로 낮추고 문구에서도 과장하지 않습니다.
- **확인하지 못한 항목은 0점이 아니라 Unknown으로 표시합니다.** CORS나 파일 미제공처럼 브라우저가 확인할 수 없는 항목은 확정 점수와 가능 범위를 나눠 보여 주며, 404처럼 서버가 확인해 준 "파일 없음"만 0점 실패로 셉니다.
- **샘플 점수는 코드가 계산한 값**입니다. 손으로 적은 기대값이 아니라 테스트가 로직 결과를 고정합니다.
- **이미지 픽셀 검증은 하지 못했습니다.** 이 실행 환경에는 헤드리스 브라우저가 없어(Playwright 브라우저 다운로드 차단) 화면은 jsdom DOM 검증으로 확인했습니다. 게시 전 실제 브라우저에서 데스크톱/모바일 1회 육안 확인을 권합니다.

---

## 10. 유지보수 메모

- 문구를 고칠 때는 **`I18N.en`과 `I18N.ko`를 함께** 고치세요. 한쪽만 고치면 테스트 1번 구간이 즉시 실패합니다.
- 새 검사를 추가하면 ①`CHECKLIST` 배점 합(30/10/30/30) ②`scoreReport`의 항목 배점 ③테스트의 기대 점수(샘플 100/53/29/92)를 같이 맞춰야 합니다.
- 앱 로직은 `index.html` 안 `<script>`에 인라인으로 들어 있습니다(단일 파일 요구). 테스트는 그 파일을 그대로 로드합니다.
