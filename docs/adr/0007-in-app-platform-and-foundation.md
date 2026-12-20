# ADR 0007: 인앱 플랫폼 및 파운데이션 아키텍처 (MVP 우선순위 재정렬)

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-20
- **선행 ADR**: [ADR 0001](0001-architecture-baseline.md), [ADR 0002](0002-phase1-core-design.md), [ADR 0005](0005-skill-runtime-and-cas-storage.md)

## 1. 맥락

Den은 셀프호스팅(도커 인스턴스 1개 = 회사 1개)으로 운영하는 AI 회사 본부입니다. 초기 로드맵에서는 사내 AI 비서 대화를 2단계 핵심으로 두었으나, 실사용 MVP 완성도를 높이려면 **Den 자체는 최소한의 공통 기반(파운데이션)만 제공하고, 실제 업무 기능은 외부·내부 인앱(In-App)을 연결해 무한히 확장하는 플랫폼 구조**가 우선입니다.

특히 현대 업무 도구는 전문 백엔드 개발자뿐 아니라 **코딩 에이전트를 활용해 앱을 만드는 빌더(Builder)**가 단기간에 제작·배포합니다. 이들이 계정·인증·알림·파일 서버를 매번 새로 구축하지 않고 Den의 규격만 맞춰 연결할 수 있어야 합니다.

## 2. 결정

### 2.1 MVP 우선순위 재정렬

- **1순위 (MVP 핵심)**: 파운데이션(사용자·초대·평면 그룹·OTP·사내 SSO·알림·파일 볼륨·감사 로그·SMTP) + 조직 마켓 인앱 등록·설치·실행 셸 + 빌더 규격.
- **2순위 (후순위)**: 사내 AI 비서 대화 고도화. 추후 인앱이 Manifest에 `mcpUrl`을 함께 선언하면 Den 비서가 사용자 OAuth 토큰과 승인 카드로 인앱 기능을 직접 호출하도록 연결합니다.

### 2.2 단일 테넌트 전제 및 권한 경계 (디스코드식 평면 그룹)

- **단일 테넌트**: 도커 인스턴스 1개 = 회사 1개입니다. Den DB에는 `tenants` 테이블을 두지 않으며, `users`가 곧 해당 회사의 구성원입니다. 외부 멀티테넌트 SaaS 인앱이 여러 Den 인스턴스를 동시에 수용할 때는 OAuth 응답의 `iss`(Den 인스턴스 URL)와 `sub`(`users.id`) 쌍으로 식별합니다.
- **디스코드식 평면 그룹 (`groups` · `group_members`)**:
  - Den 파운데이션에 부서 계층 트리(`parent_group_id`), 팀장(`leader`), 다단계 결재선 같은 HR 도메인 모델을 넣지 않습니다. 조직 구조와 결재 규칙은 회사마다 달라 공통 코어가 커버할 수 없고 소규모 팀에는 불필요한 복잡도를 만듭니다.
  - 대신 트리·직책이 없는 순수 `N:M` 평면 그룹만 제공합니다. 소규모 팀은 그룹을 0개 두고 사용해도 모든 기능이 동작합니다.
- **앱 접근 권한 vs 앱 내부 권한 분리**:
  - **Den 담당 (문지기)**: 어떤 사용자·그룹이 어떤 인앱에 접근할 수 있는지와 알림 수신 대상 묶음을 관리합니다.
  - **인앱 담당 (세부 기능)**: 들어온 사용자 중 누가 해당 앱의 관리자(예: 연차 조율 담당자)인지는 각 인앱 서버가 Den이 보증한 `denUserId` 기준으로 자체 관리합니다.

### 2.3 인앱 2단계 티어 및 OAuth 2.0 + PKCE 브리지

- **카탈로그 통합 (`catalog_items.item_type = 'app'`)**:
  - 마켓스토어 공통 메타데이터(제목·아이콘·스크린샷·승인 상태)는 기존 `catalog_items`를 재사용하고, 인앱 전용 실행 명세는 `1 : 0..1` 서브타입 테이블 `app_manifests`에 분리합니다.
  - `app_manifests`는 일반 실행 주소(`launch_url`), 선택적 관리자 설정 주소(`admin_url`), 선택적 에이전트 MCP 주소(`mcp_url`), 허용 Origin(`allowed_origins`), 인증 모드(`auth_mode: 'none' | 'oauth'`)를 가집니다.
- **2단계 인증 티어**:
  - **Tier 1 (`auth_mode = 'none'`)**: 로그인이나 백엔드 연동이 불필요한 계산기·대시보드·정적 도구는 URL 등록만으로 Den 샌드박스 iframe 안에서 즉시 실행합니다.
  - **Tier 2 (`auth_mode = 'oauth'`)**: 별도 서버·도메인에 호스팅된 업무 앱은 **OAuth 2.0 Authorization Code + PKCE**와 **`postMessage` Bridge SDK**를 통해 Discord Embedded Apps 방식의 1클릭 권한 동의 UI로 로그인합니다. 서드파티 쿠키에 의존하지 않으므로 iOS Safari 및 모바일 PWA에서도 동일하게 동작합니다.
- **관리자 진입점 통합 (`admin_url`)**:
  - 각 인앱의 도메인 설정 DB·화면은 인앱 서버가 소유하되, Manifest에 `admin_url`이 있으면 Den의 `운영 · 관리(/admin/*)` 메뉴 하위에 해당 앱 설정 항목을 자동 노출해 관리자가 한곳에서 접근할 수 있게 합니다.

### 2.4 파운데이션 하위 도메인 및 비순환 경계

Den 코어는 아래 파운데이션 API를 스코프 검증된 OAuth Bearer 토큰 기반으로 제공합니다(DDD `OHS/PL`).

1. **`identity` 확장**: 이메일 초대(`user_invitations`), 평면 그룹(`groups`, `group_members`), 이메일 OTP 로그인(`auth_otps`), OAuth 2.0 IdP(`oauth_clients`, `oauth_grants`, `oauth_tokens`), UserInfo.
2. **`notifications` (신규)**: 통합 알림함(`notifications`), 읽음 처리, 클릭 시 해당 인앱 경로로 이동하는 딥링크(`app_slug`, `deep_link_path`), 추후 PWA Web Push 구독. 순환 의존을 막기 위해 `catalog`를 import하지 않고 `app_slug`만 값으로 보관합니다.
3. **`storage` (CAS 확장)**: ADR 0005의 `LocalCasBlobStorage`(SHA-256 중복 제거)를 공용 파운데이션으로 승격하고, 인앱·사용자별 격리 메타데이터(`app_files`)와 업로드/다운로드 API를 제공합니다.
4. **`audit` (공용 감사 로그)**: 기존 `mcp_audit_logs` 외에 로그인·초대·OAuth 동의/철회·앱 설치·파일 접근 등 보안 이벤트를 기록하는 공용 `audit_logs`를 둡니다.
5. **워크스페이스 설정 확장 (`branding` / `settings`)**: 이메일 초대 및 OTP 발송을 위한 SMTP 설정과 메일 발송 포트(`MailSenderPort`)를 추가합니다.
6. **웹훅 · 스케줄러 (2차 확장)**: 직원 퇴사 시 즉시 `oauth_grants`·`oauth_tokens`를 무효화하는 것을 1차 기본으로 하고, 외부 앱 서버 이벤트 통보(`webhooks`)와 예약 실행은 2차 마일스톤으로 이어갑니다.

### 2.5 빌더 중심 규격 전략

- 디자인 시스템(`Haekii UI`) 사용은 인앱 등록의 필수 조건이 아닙니다. 단, Bridge SDK가 현재 테마(`light` / `dark`)와 안전 영역(safe-area)을 전달하고, Haekii UI 사용 시 Den 셸과 동일한 시각 톤을 즉시 맞출 수 있는 템플릿을 제공합니다.
- 규격 문서는 사람뿐 아니라 **빌더의 코딩 에이전트가 읽고 한 번에 호환 인앱을 생성할 수 있도록** 짧고 결정론적인 JSON 스키마 + 최소 브리지 SDK + 전용 빌더 스킬로 제공합니다.

## 3. 기각한 대안

- **Den 코어에 부서 트리·팀장·결재선 내장**: 회사마다 조직·겸직·다단계 결재 규칙이 달라 코어 비대화를 초래하고 소규모 팀에 불필요하므로 기각했습니다.
- **서드파티 쿠키 기반 크로스도메인 iframe SSO**: iOS Safari ITP 및 모바일 PWA 환경에서 차단되므로 기각하고 `postMessage` + OAuth 2.0 PKCE 토큰 교환 방식을 채택했습니다.
- **인앱마다 독립된 사용자 DB 운영**: 입·퇴사 관리가 앱 수만큼 분산되므로 기각하고 Den 단일 IdP + 퇴사 시 토큰 일괄 회수 방식을 채택했습니다.

## 4. 결과 및 영향

- Den은 가볍고 범용적인 OS 커널로 유지되며, 근태·연차·주간보고·회의록·일정 같은 업무 기능은 데이터 응집 단위별 인앱으로 독립 개발·배포할 수 있습니다.
- `server/`의 모든 신규 모듈은 `docs/guides/server-nestjs.md`의 11개 AST 경계 규칙과 비순환 `*Facade` 의존 방향을 그대로 준수합니다.
