# ADR-0008: 통합 메시징(`메시지`), 공용 리치 텍스트 에디터(Tiptap 3), 파일 첨부 및 봇 자율 스케줄

- **상태**: 채택 (Accepted)
- **날짜**: 2026-12-20
- **관련 문서**:
  - [ADR-0001 아키텍처 기준선](./0001-architecture-baseline.md)
  - [ADR-0003 개인 비서 및 에이전트 런타임](./0003-phase2-personal-assistant.md)
  - [ADR-0006 봇 스튜디오 및 조직 봇](./0006-bot-studio-and-org-bots.md)
  - [ADR-0007 인앱 플랫폼과 파운데이션](./0007-in-app-platform-and-foundation.md)
  - [기능 명세: 통합 메시징](../specs/messaging/spec.md)
  - [설계: 통합 메시징](../specs/messaging/design.md)

## 1. 배경

Den은 팀의 AI 본부로서 온톨로지·마켓스토어·봇 스튜디오·인앱 플랫폼을 제공하지만, 실제 일상 협업의 중심이 되는 **팀원 간 직접 대화(DM)·그룹 대화·봇과의 대화가 분리**되어 있었다. 기존 `/assistant` 화면은 개인 비서와 1:1로 대화하는 스레드 UI에 한정되어 있어 다음 한계가 드러났다.

1. **대화의 분절**: 팀원끼리 이야기하다가 조직 봇이나 내 개인 봇을 불러 회사 온톨로지를 조회하거나 작업을 맡길 수 없다.
2. **파일·서식 표현력 부족**: 채팅 입력창과 온톨로지 상세 본문 모두 파일 첨부·이미지 미리보기·리치 텍스트(코드 블록·표·멘션)를 일관되게 다루지 못한다.
3. **수동적 봇 실행**: 사용자가 먼저 말을 걸어야만 봇이 응답하며, 지정된 시각이나 반복 일정(예: 평일 오전 9시 브리핑)에 맞춰 봇이 자율적으로 작업을 수행하고 먼저 대화방에 메시지를 보내는 구조가 없다.
4. **전역 MCP 온톨로지 접근 마찰**: 외부 에이전트(T3 Code 등)가 유효한 PAT로 전역 연결했을 때 저장소에 `.den-project.json`이 없으면 회사 공통 온톨로지 조회(`ontology_search` 등)까지 차단되었다.

## 2. 결정

### 2.1 통합 `메시지` (`/messages`) 도입 및 `/assistant` 대화 통합

- 최상위 네비게이션 메뉴를 `메시지`(`메시지`, `/messages`, `/messages/$roomId`)로 일원화한다.
- 기존 `/assistant` 라우트는 `/messages`로 리다이렉트하며, 사용자의 기본 개인 봇 대화방(`bot_dm`, 목록 최상단 고정)을 기본 진입 대상으로 사용한다.
- `assistant` 바운디드 컨텍스트는 **봇 스튜디오·장기 기억·LLM 프로바이더·에이전트 실행 엔진** 역할에 집중하고(`/account/bot`, `/admin/bots`, `/admin/llm` 유지), 실제 대화방·메시지·첨부·승인·스케줄 생명주기는 신규 `messaging` 바운디드 컨텍스트가 소유한다.

### 2.2 1봇 = 1상시 대화방 + 문맥 초기화 구분선

- 개인 봇·조직 봇과의 1:1 대화(`bot_dm`)는 중복 스레드를 늘리지 않고 **봇당 1개의 상시 대화방**을 유지한다(`direct_key = bot_dm:<userId>:<botId>`).
- 대화 문맥을 비우고 새 주제로 시작하고 싶을 때는 방을 새로 파는 대신 방 안에 `context_reset` 구분선 메시지를 기록하고 `chat_rooms.context_reset_seq`를 갱신한다. LLM 컨텍스트 윈도우는 `seq > context_reset_seq` 메시지만 로드한다.
- 그룹 대화방(`group`)에는 팀원과 여러 봇(조직 봇·개인 봇)을 함께 초대할 수 있으며, 그룹 방에서는 **`@봇이름` 멘션**이 포함된 메시지에만 해당 봇이 응답한다.

### 2.3 8개 PostgreSQL 테이블 및 기존 데이터 무손실 이관 (`0010_unified_messaging.sql`)

`messaging` 컨텍스트는 다음 8개 테이블을 소유한다.

1. `chat_rooms` — `dm` / `group` / `bot_dm` 방 메타, `direct_key` 유니크, `last_seq`, `context_reset_seq`, 롤링 요약
2. `chat_room_members` — `user` / `bot` 통합 참여자(CHECK 제약 + 활성 유니크 인덱스 2종), `last_read_seq`, 고정(`pinned`), 알림 음소거(`muted`)
3. `chat_messages` — 방 내부 단조 증가 `seq`, 멱등 `client_msg_id`, `body_text`(trigram 검색) + `body_doc`(Tiptap JSON), `mentions_json`, `tool_calls_json`, 답장 참조
4. `chat_attachments` — CAS/클라우드 추상화(`storage_driver = 'local_cas' | 's3' | 'r2'`, `storage_key`), 이미지 `width`/`height`(가상 스크롤 CLS=0)
5. `chat_message_reactions` — `(message_id, user_id, emoji)` 복합 PK
6. `chat_bot_runs` — 봇 실행 이력, 트리거 유형(`dm` / `mention` / `schedule`), 모델·토큰·추정 비용
7. `chat_approvals` — 대화방 내 2단계 쓰기 승인 카드(`ontology_propose_change`, `schedule_create` 등)
8. `bot_schedules` — `once` / 5필드 `cron` + IANA 타임존(`Asia/Seoul` 기본), `next_run_at` 부분 인덱스 기반 폴링

기존 `assistant_threads`, `assistant_messages`, `assistant_approvals` 데이터는 `0010_unified_messaging.sql` 실행 시 멱등하게 `chat_rooms` / `chat_messages` / `chat_approvals`로 이관한다.

### 2.4 HTTP REST + 단일 WebSocket 하이브리드 & 포트 추상화

- **쓰기·파일 업로드·커서 기반 과거 이력(`beforeSeq`)**은 HTTP REST(`/api/v1/messages/*`)로 처리해 멱등성·권한·Swagger 계약을 일관되게 유지한다.
- **실시간 수신·봇 스트리밍(`bot.delta` / `bot.tool` / `bot.done`)·입력 중·읽음 커서·스케줄 선제 알림**은 탭당 단일 WebSocket(`/ws/messages`, `@fastify/websocket`)으로 전달한다.
- 재연결 시 클라이언트는 보유 중인 `lastSeq`를 기준으로 `GET /rooms/:id/messages?afterSeq=`를 호출해 누락분을 무손실 동기화한다.
- 2컨테이너(`den-app` + `postgres`) 셀프호스팅 단순성을 유지하기 위해 Redis를 필수로 도입하지 않고, 도메인 포트 **`RealtimeBrokerPort`**(기본 구현 `InMemoryRealtimeBroker`)와 **`BlobStoragePort`**(기본 구현 `LocalCasBlobStorage` — `StorageFacade` 위임)로 격리한다. 추후 다중 인스턴스나 S3/R2 전환 시 어댑터 교체만으로 확장한다.

### 2.5 서버 내장 `BotScheduleRunner`

- `messaging` 모듈 기동 시 30초 주기로 `bot_schedules`에서 `next_run_at <= now()`인 활성 일정을 `FOR UPDATE SKIP LOCKED`로 안전하게 점유·실행한다.
- 소유자가 비활성화되었거나 방에서 이탈한 일정은 `skipped`로 전환하고 자동 비활성화한다.
- 실행 결과는 `message_kind = 'proactive'` 메시지로 대상 방에 저장하고 WebSocket 브로드캐스트와 `NotificationsFacade.send`로 알림을 발행한다.
- 대화 중 봇이 직접 호출할 수 있는 `schedule_create`, `schedule_list`, `schedule_cancel` 도구를 제공한다(`schedule_create`는 사용자 확인용 승인 카드를 거치거나 본인 방에서 즉시 생성 가능).

### 2.6 전역 MCP 온톨로지·카탈로그 접근 가드 완화

- 프로젝트 문맥 동기화 도구(`den_project_context`, `den_recommend_context`, `den_pull_context`, `den_check_drift`, `den_freeze_context`, `den_propose_upstream`)는 기존 2중 프로젝트 격리 가드(`.mcp.json` 또는 `.den-project.json` 마커)를 그대로 유지한다.
- 조직 공통 지식·카탈로그 도구(`ontology_search`, `ontology_get`, `ontology_impact`, `ontology_propose_change`, `catalog_search`, `catalog_get_skill`, `catalog_get_mcp_spec`)는 프로젝트 바인딩이 없는 전역 PAT 연결에서도 유효한 PAT와 스코프 검증을 통과하면 허용(`guard_mode = 'pat_org_open'`)해 외부 에이전트가 별도 마커 파일 없이도 회사 온톨로지를 조회·제안할 수 있게 한다.

### 2.7 공용 Tiptap 3 리치 에디터 + `react-dropzone` + 가상 스크롤

- 프론트엔드 공용 컴포넌트(`web/src/shared/ui/rich-editor/`)를 Tiptap 3(`@tiptap/react`, `@tiptap/starter-kit`, 표, 코드 하이라이트, 멘션)와 Haekii UI `soft` 토큰으로 구축해 **문서용(`DenRichDocument` — 온톨로지 상세 등)**과 **채팅 입력용(`DenChatComposerEditor`)**으로 재사용한다.
- 첨부 파일 업로드는 `react-dropzone` 기반으로 드래그 앤 드롭·클립보드 붙여넣기·파일 선택·업로드 진행/취소를 지원하고, 이미지 라이트박스를 제공한다.
- 메시지 타임라인은 `@tanstack/react-virtual` 역방향 가상 스크롤과 낙관적 전송(`clientMsgId`), 데스크탑 3단 풀블리드(`/notifications`와 동일 리듬) 및 모바일 2화면 분리(`/messages` 목록 + `PhoneBar` ↔ `/messages/$roomId` 전체 화면 `100dvh`, `PhoneBar` 숨김)를 적용한다.

## 3. 기각한 대안

1. **SSE 전용 실시간 통신**: 봇 스트리밍은 가능하나 팀원 간 그룹 채팅의 실시간 양방향 이벤트(입력 중, 그룹 내 타인의 봇 스트리밍 동시 관람, 재연결 동기화)에 부적합해 단일 WebSocket + REST 하이브리드를 선택했다.
2. **Redis 즉시 필수 도입**: 소규모 셀프호스팅(2컨테이너) 운영 복잡도를 불필요하게 높인다. `RealtimeBrokerPort` 추상화로 단일 노드 비용을 0으로 유지하면서 수평 확장 경로만 열어둔다.
3. **종단간 암호화(E2EE)**: 회사 내부 협업·전체 텍스트 검색·AI 봇의 문맥 참조와 충돌한다. 대신 모든 API·WebSocket·첨부 다운로드에 엄격한 방 멤버십 인가를 강제한다(관리자라도 타인의 DM·개인 봇 방 열람 불가).
4. **기존 봇별 다중 스레드 유지**: 팀 DM·그룹 채팅과 섞였을 때 목록 인지 복잡도가 급증한다. 1봇 1상시 방 + `context_reset` 구분선으로 일관성을 확보했다.

## 4. 결과 및 영향

- `server/drizzle/0010_unified_messaging.sql` 적용 시 기존 `assistant_threads` 대화 이력이 자동으로 `chat_rooms`/`chat_messages`로 이관된다.
- 기존 `assistant` REST 엔드포인트와 봇 스튜디오(`/account/bot`, `/admin/bots`, `/admin/llm`)는 하위 호환을 유지한다.
- 모든 메시지와 첨부 파일은 방 멤버십 검증을 통과한 참여자만 조회할 수 있다.
