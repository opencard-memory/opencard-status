# OpenCard Status

`https://status.opencard.uk` — OpenCard 전체 웹 서비스·API의 실시간 운영 상태, 최근 90일 가동률·응답 시간, 장애 이력 및 정기점검 일정을 안내하는 독립 상태 페이지.

**홈서버(`opencard`)에 의존하지 않습니다.** Cloudflare Workers + Workers KV + Cron Trigger + Resend로 동작하므로 홈서버가 꺼져 있어도 상태 페이지와 헬스 체크는 계속 살아 있습니다.

## 구성

| 구성요소 | 내용 |
| --- | --- |
| 프론트엔드 + API + Cron | Cloudflare Worker `opencard-status` (단일 ES 모듈, `dist/worker.js`) |
| 상태 저장 | Workers KV 네임스페이스 `opencard-status` (바인딩 `STATUS_KV`, 키 `state:v1`·`sub:<token>`) |
| 헬스 체크 | Cron Trigger `*/5 * * * *` (5분마다 21개 서비스 점검, 첫 응답 200·본문 확인·응답 시간 기록). KV `state:v1` 저장은 상태 변경·장애/점검 변경·날짜 변경·관리자 수동 점검 시 즉시, 그 외에는 30분마다 1회 |
| 이메일 알림 | Resend API (`status@opencard.uk`, 도메인 `opencard.uk` DKIM/SPF 검증 완료) |
| 도메인 | `status.opencard.uk` — Workers Custom Domain (Cloudflare DNS `opencard.uk` 존) |
| 정적 자산 | `public/` — `/`, `/terms`, `/privacy`, `/admin`, `/robots.txt`, `/sitemap.xml`, `/404` |

## 모니터링 대상 (21개 · OpenNavi 제외)

핵심: OpenCard 홈페이지(`www.opencard.uk`), OpenCard API(`koreabrawl.duckdns.org:1082/api/health`)
클라우드·계정: OpenCard Cloud(`cloud.opencard.uk`), OpenCard One(`account.opencard.uk` `/api/health`)
AI: OpenCard AI(`chat.opencard.uk`), OpenCard AI Studio(`aiapihost.opencard.uk`), OpenCard Code(`codemaker.opencard.uk`), AI 무한 토론장(`aidualtalk.pages.dev`)
서울 지하철: OpenCard Voice(`seoulmetrovoice.opencard.uk`), OpenCard Metro(`seoulmetroscreen.opencard.uk`)
뉴스·미디어: 조이고뉴스 2(`www.joygonews.uk`, `m.joygonews.uk`), JEGA TV(`jegatv.joygonews.uk`)
도구: OpenCard Message(`message.opencard.uk`), OpenCard PDF(`pdf.opencard.uk`), OPEN ANDROID 모니터(`keepfree.opencard.uk`), OpenCard Developers(`developers.opencard.uk`), OpenCard Paste(`paste.opencard.uk`), OpenCard Go(`go.opencard.uk`)
지원·블로그: OpenCard Support(`support.opencard.uk`), OpenCard Blog(`blog.opencard.uk`)

## 기능

- **실시간 상태**: 서비스별 상태(정상·응답 지연·서비스 중단·점검 중), HTTP 상태, 현재 응답 시간(ms), 90일 일별 가동률 바
- **최근 90일 가동률·응답 시간**: 서비스별 90일 가동률(%), 90일 평균 응답 시간(ms), 일별 검사 횟수. 서비스 행을 누르면 상세 패널이 열립니다.
- **장애 이력 & 정기점검 일정**: 활성 장애 타임라인, 과거 장애·점검 이력(접기/펼치기), 예정된 정기점검(기본 시드: 2026-12-24 22:00 ~ 12-25 18:00 KST DB·클라우드·OAuth 점검)
- **자동 장애 감지**: 연속 2회 이상 비정상 점검(약 10분) 시 자동 장애 등록, 연속 2회 정상 시 자동 복구 처리. 점검 중인 서비스는 장애 알림을 만들지 않습니다.
- **이메일 알림**: 구독 → 확인 메일 링크 → 구독 완료. 장애 발생·복구·업데이트·정기점검 등록 시 구독자에게 한국어/영어로 발송. 모든 메일 하단에 수신 해지 링크(`List-Unsubscribe` 헤더 포함).
- **한국어·영어**: `KO/EN` 토글, `detectLang()`(`?lang=` → `localStorage` → `navigator.languages`) 자동 감지
- **SEO**: `robots.txt`, `sitemap.xml`, canonical, hreflang, Open Graph, JSON-LD
- **디자인**: OpenCard Cloud와 같은 다크/모던 UI, 모바일 390×844 최적화

## API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/health` | Worker 자체 헬스 체크 `{ok:true}` |
| GET | `/api/status` | 공개 상태 JSON (서비스·90일 이력·장애·점검) |
| POST | `/api/subscribe` | `{email, lang}` — 구독 신청(확인 메일 발송) |
| GET | `/api/confirm?token=…` | 구독 확인 |
| GET/POST | `/api/unsubscribe?token=…` | 구독 해지 |

### 관리자 API (`Authorization: Bearer <STATUS_ADMIN_TOKEN>` 또는 `X-Admin-Token`)

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/admin/state` | 운영 현황 전체(서비스·장애·점검·구독자 수) |
| POST | `/api/admin/check` | 지금 즉시 헬스 체크 실행 |
| POST | `/api/admin/incidents` | 장애 등록 `{title,titleEn,severity,status,serviceIds,message,messageEn,notify}` |
| POST | `/api/admin/incidents/:id/update` | 장애 업데이트·복구 `{message,messageEn,status,notify}` |
| PATCH/DELETE | `/api/admin/incidents/:id` | 장애 수정·삭제 |
| POST | `/api/admin/maintenances` | 정기점검 등록 `{title,titleEn,description,descriptionEn,startAt,endAt,services,notify}` |
| PATCH/DELETE | `/api/admin/maintenances/:id` | 정기점검 수정·삭제 |
| GET | `/api/admin/subscribers` | 구독자 목록 |

관리자 페이지: `https://status.opencard.uk/admin` (관리자 토큰은 볼트 `STATUS_ADMIN_TOKEN`에 저장, 페이지는 `sessionStorage`에만 보관).

## 빌드 · 배포

```bash
# 1) 정적 자산 + Worker 번들
python3 scripts/build.py        # -> dist/worker.js

# 2) Cloudflare 배포 (KV 생성 → Worker 업로드 → Cron → Custom Domain)
CLOUDFLARE_STATUS_TOKEN="$CLOUDFLARE_STATUS_TOKEN" \
STATUS_ADMIN_TOKEN="$STATUS_ADMIN_TOKEN" \
RESEND_API_KEY="$RESEND_API_KEY" \
UPSTASH_REDIS_REST_URL="$UPSTASH_REDIS_REST_URL" \
UPSTASH_REDIS_REST_TOKEN="$UPSTASH_REDIS_REST_TOKEN" \
python3 scripts/deploy.py
```

- 비밀 값은 저장소에 넣지 않습니다. 모두 `vault`(CLOUDFLARE_STATUS_TOKEN, STATUS_ADMIN_TOKEN, RESEND_API_KEY, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN)에 있으며, `scripts/deploy.py`가 Worker 비밀 바인딩(`secret_text`)으로 주입합니다.
- 배포 후 `POST /api/admin/check`로 첫 점검을 실행합니다.

### Cloudflare 리소스

- Worker: `opencard-status` · Cron: `*/5 * * * *` · 바인딩: `STATUS_KV`(KV `opencard-status`), `STATUS_ADMIN_TOKEN`, `RESEND_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SITE_URL`
- Upstash Redis `opencard-edge` (Tokyo `ap-northeast-1`, Free 250 MB / 500k commands·month) — 핫 상태 키 `oc:status:state:v1`
- 서비스 바인딩: `SVC_DEVELOPERS`·`SVC_SUPPORT`·`SVC_BLOG`·`SVC_PASTE`·`SVC_GO` — 같은 `opencard.uk` 존의 다른 Worker는 공개 도메인으로 fetch하면 더미 오리진(AAAA `100::`)으로 가 522가 되므로, 서비스 바인딩으로 직접 호출해 점검합니다(`scripts/deploy.py`가 바인딩을 함께 업로드).
- 라우트: Zone `opencard.uk`의 Worker Route `status.opencard.uk/*` → `opencard-status` + 프록시 DNS `status` AAAA `100::` (Cloudflare가 Worker에서 응답). `scripts/deploy.py`가 자동으로 맞춥니다.

### Workers Free 플랜 한도 설계

- **fetch 서브리퀘스트 50회/호출**: 헬스 체크 21회 + 알림 메일 최대 22통(`MAX_ALERT_SENDS_PER_RUN`)으로 제한. 구독자 상한 25명(`MAX_SUBSCRIBERS`, 초과 시 429 `too_many`).
- **KV 일일 한도(계정)**: 쓰기 1,000회/일 — 5분 Cron은 매번 점검하고 최신 상태(서비스 결과·오늘 이력 카운터·연속 카운터)는 **매 실행 Upstash Redis `oc:status:state:v1`에 저장**합니다. Workers KV(영구 기록: 장애·유지보수·90일 이력)는 **자동 장애 발생·확대·복구, KST/UTC 날짜 변경, 관리자 수동 점검(`/api/admin/check`)·관리자 CRUD, 6시간 주기 백업(`STATE_KV_BACKUP_MS`)** 때만 씁니다 → 평시 약 6회/일(날짜 2 + 백업 4) + 장애/관리자 작업. Upstash가 설정되지 않았거나 요청이 실패하면 기존 KV 전용 동작(상태 변경 시 또는 30분 `STATE_SAVE_INTERVAL_MS`)으로 자동 폴백합니다. 목록 호출은 구독자 확인·어드민 조회 때만 사용.

### Resend (이메일 발송)

- 도메인 `opencard.uk` (Resend Tokyo `ap-northeast-1`, 상태 verified)
- DNS 레코드(Cloudflare `opencard.uk` 존): `resend._domainkey` TXT(DKIM), `rsend` CNAME `rsend-apne1.forge.rmta.net`, `send` CNAME `send.forge.rmta.net` (DNS only), `_dmarc` TXT `v=DMARC1; p=none;`
- 발신 주소: `OpenCard Status <status@opencard.uk>` · API 키: Resend **Sending access** 전용 키(`RESEND_API_KEY`)

## 데이터 구조 (KV `state:v1`)

```jsonc
{
  "updatedAt": "2026-12-22T11:40:00.000Z",
  "services": { "www": { "status": "operational", "httpStatus": 200, "responseMs": 89, "error": null, "checkedAt": "…" } },
  "history": { "www": { "2026-12-22": { "t": 12, "ok": 12, "deg": 0, "down": 0, "sumMs": 1100, "minMs": 80, "maxMs": 130 } } },
  "track": { "www": { "bad": 0, "good": 12 } },
  "incidents": [ { "id": "inc_…", "auto": true, "serviceId": "www", "severity": "major", "status": "resolved", "startedAt": "…", "resolvedAt": "…", "updates": [ … ] } ],
  "maintenances": [ { "id": "mnt_…", "title": "…", "startAt": "…", "endAt": "…", "services": ["all"] } ]
}
```

구독자는 `sub:<token>` 키에 `{email, lang, createdAt, confirmed, confirmedAt?}`로 저장됩니다.

> KV의 `state:v1`은 영구 기록(장애·유지보수·90일 이력·streak)이며, 공개 읽기(`/api/status`·SSR 페이지·어드민 상태)는 Upstash Redis 핫 상태 `oc:status:state:v1`을 먼저 읽고 없거나 실패하면 KV로 폴백합니다. `updatedAt`·서비스 `checkedAt`은 마지막 5분 점검 시점(핫 상태 기준)이고, KV의 `kvSavedAt`이 마지막 KV(영구) 저장 시점입니다. 90일 가동률(%)은 `(t - down) / t` 비율이라 핫 상태/KV 어느 쪽에서 계산해도 동일합니다.

## 파일 구성

```
src/worker.js          Worker 본체 (체크, 상태 API, 구독/확인/해지, 관리자 API, 메일)
public/index.html      상태 페이지
public/styles.css      다크/모던 UI 스타일 (모바일 390×844 최적화 포함)
public/app.js          상태 페이지 프론트엔드 (KO/EN, detectLang, 렌더링)
public/admin.html      관리자 콘솔
public/admin.js        관리자 콘솔 스크립트
public/terms.html      이용약관 (KO/EN)
public/privacy.html    개인정보처리방침 (KO/EN)
public/legal.js        약관·방침 언어 전환
public/404.html       404 페이지
public/robots.txt      robots.txt
public/sitemap.xml     sitemap.xml
scripts/build.py       정적 자산 인라인 번들
scripts/deploy.py      Cloudflare REST API 배포 (KV·Worker·Cron·도메인)
wrangler.toml          참고용 Wrangler 설정 (REST 배포와 동일 구성)
```

## 문의

- 일반 문의: OpenCard Support (https://support.opencard.uk)
- 소스: https://github.com/opencard-memory/opencard-status (MIT)
