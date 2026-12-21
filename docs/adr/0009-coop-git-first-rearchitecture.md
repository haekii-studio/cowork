# ADR-0009: Co-op 리브랜딩 · Git-First 다중 호스팅 연동 · 익스텐션 2축 · 정보 구조 다이어트

- **상태**: 채택됨 (Accepted)
- **날짜**: 2026-12-21
- **선행 ADR**:
  - [ADR-0004 관리형 컨텍스트·스킬 배포](./0004-managed-context-delivery.md) (원본 보관 방식을 Git-First로 재정렬)
  - [ADR-0005 스킬 실행 환경 분리 및 CAS 스토리지](./0005-skill-runtime-and-cas-storage.md) (웹 3단계 업로드 기본값을 Git 자동 발견 기본값으로 전환)
  - [ADR-0007 인앱 플랫폼과 파운데이션](./0007-in-app-platform-and-foundation.md) (`coop-app.json` 자동 감지·재승인 보안 경계 및 개인 즐겨찾기 확장)
  - [ADR-0008 통합 메시징과 리치 에디터](./0008-unified-messaging-and-rich-editor.md)

## 1. 배경

초기 버전(Den v0.2.0)은 비개발자까지 포함한 범용 올인원 레지스트리를 전제로 웹 편집기, 3단계 스킬 업로드 위저드, 온톨로지 웹 수정·리비전 롤백, 검토 대기 큐(`/admin/governance`), 10개의 관리자 화면을 모두 내장했다. 실제 개발 회사 운영 시나리오로 점검해 보니 다음 구조적 마찰이 드러났다.

1. **원본의 이중화와 검토 마찰**: 개발 팀의 스킬·가이드·앱 명세·온톨로지는 이미 Git 저장소에서 PR과 코드 리뷰로 관리된다. 웹 편집기와 `/admin/governance` 검토 큐를 별도로 두면 Git과 DB가 이중 원본이 되어 드리프트가 누적된다.
2. **단일·수동 외부 피드의 한계**: 기존 `feed_sources`는 공개 Git URL을 수동 입력해 `git clone`하는 방식에 한정되어 사내 GitHub·GitLab·Gitea 다중 호스팅 연결, 토큰 인증, 저장소 탐색(`Browse`), 실시간 웹훅 자동 반영을 지원하지 못한다.
3. **마켓스토어 과포장과 동선 분산**: 사내 앱 3~15개·스킬 10~30개 규모에 5개 유형(앱·스킬·MCP·가이드·번들)과 9개 카테고리 마켓 포장은 과하며, 실행 메뉴(`탐색`)와 설치·장착 메뉴(`마켓스토어`)의 이름과 경계가 직관적이지 않다.
4. **관리자 화면 분산**: 브랜딩·SMTP, 사용자·그룹, 조직 봇·AI 모델 등 응집도가 높은 설정이 10개 별도 메뉴로 쪼개져 탐색 비용이 크다.
5. **제품명 가독성**: `Den`은 제품 성격을 즉시 드러내지 못하며, 오픈소스 공개를 앞두고 "팀·앱·AI가 함께 일하는 셀프호스트 코워크 본부"를 담백하게 표현할 이름이 필요하다.

## 2. 결정

### 2.1 제품 리브랜딩 (`Den → Co-op`)

- **표시 이름(UI · 로고 · 문서)**: **`Co-op`** — 영어권에서 `Coop`이 명사(닭장)로 오독되는 문제를 막고, 한국어(`코옵`)와 영어 모두 "함께 일하기(Co-op)"로 즉시 읽히도록 하이픈 표기를 채택한다.
- **코드 · 저장소 · 도메인 · 규약 파일 · 환경변수**: **`coop`** (`haekii-studio/co-op`, `coop-app.json`, `COOP_*` 우선 + 기존 `DEN_*` 하위 호환 유지).
- **한 줄 정체성**: *"개발 팀을 위한 셀프호스트 코워크 본부 — Git · 인앱 · AI"*.

### 2.2 Git-First 원본 원칙 및 다중 Git 호스팅 1:N 연동 (`/admin/git`)

Co-op의 핵심 타깃을 **개발 회사**로 명확히 하고, 스킬·가이드·인앱 매니페스트·온톨로지의 원본(Single Source of Truth)을 Git 저장소로 고정한다. Co-op PostgreSQL DB는 **런타임 커널**(계정·평면 그룹·세션·OAuth IdP·메시징·알림·감사·봇·개인 즐겨찾기)과 **Git에서 동기화된 읽기 전용 인덱스** 역할을 맡는다.

1. **1:N 다중 Git 호스팅 (`git_connections`, `git_connection_repos`)**:
   - 조직당 1개 호스팅으로 제한하지 않고, 사내 **GitHub**(PAT · GitHub App Installation Token), **GitLab**(클라우드 · 셀프호스트), **Gitea**(셀프호스트)를 필요한 만큼 연결한다.
   - 각 연결 아래에서 `Browse` API로 그룹·조직·저장소 목록을 실시간 탐색해 추적할 저장소와 브랜치를 선택한다.
2. **토큰 보안 · SSRF · 리다이렉트 방어**:
   - 접근 토큰과 웹훅 시크릿은 `secret-box`(AES-256-GCM)로 암호화 저장하며, 응답에는 마스킹 힌트만 노출한다.
   - 기존 연결을 수정할 때 `baseUrl`이 변경되면 저장된 기존 토큰의 자동 재사용을 차단해 SSRF를 통한 자격증명 유출을 막는다.
   - 원격 API 검증 요청은 `redirect: "manual"`로 수행해 `301/302` 리다이렉트(인증 헤더 유출·잘못된 URL), HTML 응답, `401/403/404`를 구분한 명확한 진단 메시지를 반환한다.
   - URL 스킴은 `http:` / `https:`만 허용하며 자격증명이 포함된 URL(`user:pass@host`)과 클라우드 메타데이터 IP(`169.254.169.254` 등)를 항상 차단한다. 사내망 셀프호스트 GitLab/Gitea 지원을 위해 사설망 호스트는 관리자가 명시적으로 `allowPrivateNetwork`를 켠 연결에서만 허용한다.
3. **웹훅 + 경량 폴링 이중 동기화**:
   - 연결별 `webhook_secret`을 발급해 `POST /api/v1/webhooks/git/:connectionId`에서 서명 검증(GitHub `X-Hub-Signature-256`, Gitea `X-Gitea-Signature`, GitLab `X-Gitlab-Token`) 후 즉시 대상 저장소를 재동기화한다.
   - 인바운드 웹훅이 차단된 방화벽 내부 환경을 위해 `ETag`/원격 최신 커밋 SHA 비교 기반 경량 주기 폴링과 수동 `지금 동기화`를 함께 제공한다.
4. **공개 스킬 기본 피드 구독**:
   - `Haekii 공식 스킬`(`haekii-official`, `https://github.com/haekii-studio/skills`)을 기본 공개 피드로 자동 등록·제공하며 관리자가 원할 때 켜거나 끌 수 있다. 추가 외부 공개 저장소도 `/admin/git` 하단의 `공개 스킬 피드` 영역에서 통합 관리한다.
5. **Kaneo식 2단계 설정 UX**:
   - `/admin/git`은 호스팅별 아코디언 행으로 구성하고, 펼쳤을 때 **Step 1(서버 URL · 인증 토큰 입력 → 실시간 연결 검증)** → **Step 2(`Browse` 피커로 대상 저장소·브랜치 선택)** → **`Webhook URL / Secret` 원클릭 복사** 흐름을 제공한다.

### 2.3 저장소 자동 발견 규약 및 인앱 보안 경계

연결된 저장소에서 다음 3종 파일을 자동 발견해 인덱싱한다.

| 저장소 경로 규약 | 반영 대상 | 동기화 정책 |
| --- | --- | --- |
| `skills/<slug>/SKILL.md` (+ 하위 파일), `guides/<slug>.md` | 익스텐션 > **`스킬`** | 머지 즉시 자동 반영. 출처 네임스페이스/태그로 `Haekii 공식`과 `우리 조직`을 구분하며, 동일 슬러그 충돌 시 사내 저장소가 우선(Override)한다. Git에서 삭제되면 소프트 삭제한다. |
| `coop-app.json` (루트 또는 `apps/*/coop-app.json`) | 익스텐션 > **`앱`** | 최초 감지는 `pending_install`(`미설치`) 대기. 아래 3중 보안 경계를 강제한다. |
| `ontology/**/*.{yaml,yml,md}` | 온톨로지(레이어 1) | 머지 즉시 엔티티·관계 그래프·영향도 인덱스를 자동 갱신한다. |

**`coop-app.json` 규격과 3중 보안 경계**:

- 선언 필드: `schemaVersion`, `slug`, `title`, `description`, `version`, `iconUrl`, `homepageUrl`, `launchUrl`, `adminUrl`, `mcpUrl`, `capabilities`(`("ui" | "mcp" | "a2ui")[]`), `authMode`(`"none" | "oauth"`), `requestedScopes`, `allowedOrigins`, `redirectUris`, `tags`.
- **경계 1 (최초 감지 시 미설치 대기)**: Git에서 새 `coop-app.json`이 발견되어도 OAuth 클라이언트를 자동 발급하거나 조직 설치하지 않는다. `approval_status = 'pending_install'` 상태로 익스텐션에 노출하고, 관리자가 **`설치 · SSO 활성화`**를 눌렀을 때 OAuth 클라이언트를 발급하고 활성화한다.
- **경계 2 (스코프 증가 · Origin 변경 시 재승인 대기)**: 이미 설치된 앱의 `coop-app.json`에서 `requestedScopes`가 늘어나거나 `launchUrl` · `adminUrl` · `mcpUrl`의 **Origin(프로토콜+호스트+포트)**이 변경되면 실행 중인 매니페스트를 덮어쓰지 않고 `approval_status = 'pending_reapproval'`과 `pending_manifest_json`에 보관해 관리자 재승인을 요구한다.
- **경계 3 (원본 연결 끊김 시 무중단 경고)**: Git 저장소에서 `coop-app.json`이 삭제되거나 연결 토큰이 만료되어도 이미 발급된 OAuth 클라이언트와 조직 설치를 즉시 끊지 않고 `source_disconnected = true` 경고 배지로 표시해 업무 중단을 막는다.

### 2.4 사이드바 재구성 · 개인 DB 앱 즐겨찾기 · 익스텐션 2축

1. **워크스페이스 사이드바 4축**:
   - **`메시지`** (`/messages`)
   - **`앱`** (`/explore`) — **개인별 DB 즐겨찾기(`user_app_favorites`) 하위 트리**를 데스크탑 사이드바에 펼침/접힘 가능하게 노출한다. 즐겨찾기가 0개이면 하위 트리 없이 1줄 `앱`만 표시한다.
   - **`익스텐션`** (`/catalog`) — 구 `마켓스토어` 개편.
   - **`알림함`** (`/notifications`)
2. **개인별 DB 즐겨찾기 동작 규칙**:
   - `user_app_favorites(user_id, catalog_item_id, position, created_at)`에 저장해 PC·집·모바일 간 일관성을 유지한다.
   - 데스크탑 사이드바 하위 항목 클릭 시 런처를 거치지 않고 해당 인앱(`/explore?app=<slug>`)이 즉시 열린다.
   - 모바일에서는 `앱` 화면 최상단에 **`즐겨찾기`** 섹션을 먼저 노출하고 아래에 `전체 앱`을 배치한다.
   - 관리자가 앱을 삭제·비활성화하거나 그룹 접근 권한을 회수하면 즐겨찾기 조회 시 권한 필터가 자동 적용되어 깨진 항목이 남지 않는다.
3. **익스텐션 2축 단순화 (`앱` · `스킬`)**:
   - 대분류를 **`앱`**과 **`스킬`** 2개 탭으로 단순화한다(기존 `guide`는 스킬의 `상시 규칙` 성격으로, `mcp`는 앱의 `[MCP]` 능력 또는 스킬/연동으로, `bundle`은 추천 팩 섹션으로 정리).
   - 모든 익스텐션 카드·상세에 **능력 배지**(`화면 UI` · `MCP` · `A2UI` / `절차` · `상시 규칙`)와 **출처 필터**(`전체` · `Haekii 공식` · `우리 조직`)를 제공한다.
   - 기존 3단계 수동 스킬 업로드 위저드 모달을 제거하고 Git 연동 및 원본 PR 안내 중심으로 전환한다.

### 2.5 온톨로지(지식 허브) Git 읽기 전용 전환

- 온톨로지 기능 자체는 유지하되, **Git 저장소(`ontology/`) 자동 동기화 기반 읽기 전용 뷰**로 전환한다.
- 웹 UI의 직접 생성 모달, 상세 문서·속성 편집 폼, 수동 리비전 롤백, 일괄 승인·삭제, `/admin/governance` 수동 YAML 업로드를 제거한다.
- 관계 그래프(Outgoing/Incoming), **`WITH RECURSIVE` 영향도 분석(`ontology_impact`)**, AI 비서·외부 Remote MCP 검색 도구는 그대로 유지하며, 주 사이드바에서 독립 항목을 덜어내고 통합 검색(`Ctrl+K`) 및 `/ontology` 경로로 접근한다.

### 2.6 운영 · 관리 페이지 다이어트 (10개 → 5개)

운영·관리 메뉴를 다음 5개(+ 설치된 인앱의 `adminUrl` 메뉴)로 통합한다.

| 통합 메뉴 | 기본 경로 | 통합된 하위 탭 · 역할 |
| --- | --- | --- |
| **Git 연동** | `/admin/git` | 다중 Git 호스팅 1:N 연결 · 저장소 피커 · 웹훅 · 공개 스킬 기본 피드 (구 `/admin/feeds` · `/admin/projects` 대체) |
| **멤버 · 그룹** | `/admin/users` | 팀원 · 초대장 · 평면 그룹 탭 통합 (구 `/admin/groups` 통합) |
| **AI · 봇** | `/admin/bots` | 조직 공용 봇 스튜디오 · AI 모델(LLM 프로바이더) 탭 통합 (구 `/admin/llm` 통합) |
| **워크스페이스** | `/admin/branding` | 브랜딩(이름·로고·아이콘) · SMTP 메일 · 로그인 2FA 탭 통합 (구 `/admin/smtp` 통합) |
| **감사 로그** | `/admin/audit-logs` | 보안/인앱 · MCP 연동 감사 로그 유지 |

- `/admin/governance`, `/admin/feeds`, `/admin/projects` 메뉴 및 라우트를 정리하고, 구버전 리다이렉트 라우트 4개(`_app/assistant.tsx`, `_app/developer.tsx`, `_app/projects.tsx`, `_app/settings/tokens.tsx`)를 제거한다.
- 기존 URL(`/admin/groups`, `/admin/llm`, `/admin/smtp`)로 북마크 진입 시 통합 페이지의 해당 탭으로 자연스럽게 리다이렉트해 호환성을 지킨다.

## 3. 기각한 대안

1. **조직당 단일 Git 호스팅 연결 고정**: 실제 개발 회사는 공개 스킬용 GitHub와 사내 제품용 GitLab/Gitea를 병행하는 경우가 흔하므로 기각하고 1:N 다중 연결을 채택했다.
2. **온톨로지 기능 전면 삭제**: 제품·도메인·보안 키·정책 간 연쇄 영향도 분석(`ontology_impact`)과 코딩 에이전트 MCP 조회 가치가 크므로, 웹 편집기만 제거하고 Git 동기화 기반 읽기 전용 엔진으로 경량 유지했다.
3. **앱 즐겨찾기의 `localStorage` 저장**: 회사 PC·모바일 간 동기화가 깨지고 권한 회수 시 잔여 항목이 남으므로 DB(`user_app_favorites`) 저장을 채택했다.
4. **Git 푸시 시 인앱 OAuth 자동 발급 및 스코프 자동 승격**: 저장소 커밋 권한만으로 사내 SSO 스코프나 허용 Origin을 임의 확장할 수 있는 보안 허점이 생기므로, 최초 설치 승인과 스코프·Origin 변경 재승인 게이트를 필수화했다.

## 4. 결과 및 영향

- 신규 마이그레이션 `server/drizzle/0013_coop_git_connections_and_favorites.sql`로 `git_connections`, `git_connection_repos`, `user_app_favorites` 테이블과 `app_manifests`의 승인/재승인/원본 연결 상태 컬럼, `catalog_items`의 출처·원본 링크 메타 컬럼을 추가한다.
- 기존 `server/`의 11개 AST 아키텍처 경계 규칙(`test/architecture-boundary.spec.ts`)과 비순환 컨텍스트 DAG를 그대로 준수한다.
- 신규 Git 연동 도메인·어댑터는 `modules/catalog` 내부의 `domain/git-connection/`, `application/git-connection/`, `infrastructure/` 계층으로 응집하고, 온톨로지 동기화는 `ONTOLOGY_FACADE_TOKEN` 공개 계약으로만 위임한다.
