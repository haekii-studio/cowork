# 설계 문서: 통합 메시징(`메시지`), 공용 리치 에디터 및 자율 봇 스케줄

- **관련 ADR**: [ADR-0008](../../adr/0008-unified-messaging-and-rich-editor.md)
- **기능 명세**: [spec.md](./spec.md)

## 1. 바운디드 컨텍스트 경계

```text
messaging (신규)
 ├── imports IdentityModule       (AuthGuard, IdentityFacade — 사용자 조회·세션/PAT 검증)
 ├── imports AssistantModule      (AssistantFacade — 개인 봇 보장·접근 가능 봇·스트리밍 턴 실행)
 ├── imports StorageModule        (StorageFacade — CAS 바이너리 저장/조회)
 ├── imports NotificationsModule  (NotificationsFacade — 멘션·선제 스케줄 알림)
 └── imports OntologyModule       (OntologyFacade — 승인된 온톨로지 변경 초안 실행)
```

`messaging`은 단방향 DAG 최상위 협업 컨텍스트로 배치하며, `ontology`·`storage`·`notifications`·`identity`·`assistant`는 `messaging`에 역의존하지 않는다.

## 2. 데이터 모델 (`0010_unified_messaging.sql`)

| 테이블 | 역할 | 핵심 인덱스·제약 |
| --- | --- | --- |
| `chat_rooms` | 방 메타(`dm`/`group`/`bot_dm`), `last_seq`, `context_reset_seq` | `uq_chat_rooms_direct_key` (활성 1:1 중복 방지) |
| `chat_room_members` | `user` / `bot` 통합 참여자, `last_read_seq`, `pinned`, `muted` | CHECK(배타적 user/bot) + 활성 유니크 인덱스 2종 |
| `chat_messages` | 방 내부 단조 `seq`, `client_msg_id`, `body_text` + `body_doc`, `mentions_json`, `tool_calls_json` | `uq_chat_messages_room_seq`, `uq_chat_messages_room_client_id`, `gin_trgm_ops` |
| `chat_attachments` | `storage_driver` (`local_cas`/`s3`/`r2`), `storage_key`, `width`/`height` | `idx_chat_attachments_message`, `idx_chat_attachments_room_created` |
| `chat_message_reactions` | 메시지별 이모지 반응 | PK `(message_id, user_id, emoji)` |
| `chat_bot_runs` | 봇 실행 단위(`dm`/`mention`/`schedule`), 토큰·비용 추적 | `idx_chat_bot_runs_room_started`, `idx_chat_bot_runs_bot_started` |
| `chat_approvals` | 방 내부 2단계 쓰기 승인 카드 | `idx_chat_approvals_room`, `idx_chat_approvals_requester_status` |
| `bot_schedules` | `once`/`cron` + `timezone`, `next_run_at` | `idx_bot_schedules_due` (워커 폴링용 부분 인덱스) |

## 3. HTTP REST 계약 (`/api/v1/messages/*`)

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET` | `/api/v1/messages/directory` | 대화 상대 선택용 활성 팀원·접근 가능 봇 목록 |
| `GET` | `/api/v1/messages/rooms` | 내 대화방 목록(개인 봇 자동 보장, 미읽음 건수·최근 메시지 포함) |
| `POST` | `/api/v1/messages/rooms` | DM / Bot DM 열기(기존 방 재사용) 또는 그룹 방 생성 |
| `GET` | `/api/v1/messages/rooms/:roomId` | 방 상세(참여자·봇·대기 승인·일정 수 포함) |
| `PATCH` | `/api/v1/messages/rooms/:roomId` | 방 이름·설명 변경, 고정(`pinned`), 음소거(`muted`) |
| `POST` | `/api/v1/messages/rooms/:roomId/members` | 그룹 방에 팀원 또는 봇 초대 |
| `DELETE` | `/api/v1/messages/rooms/:roomId/members/:memberId` | 그룹 방 참여자 제외 또는 나가기 |
| `PATCH` | `/api/v1/messages/rooms/:roomId/read` | 읽음 커서(`lastReadSeq`) 갱신 |
| `POST` | `/api/v1/messages/rooms/:roomId/reset-context` | 봇 문맥 초기화 구분선 삽입 + `context_reset_seq` 갱신 |
| `GET` | `/api/v1/messages/rooms/:roomId/messages` | 커서 조회(`beforeSeq` 과거 로드 / `afterSeq` 재연결 동기화 / `q` 검색) |
| `POST` | `/api/v1/messages/rooms/:roomId/messages` | 메시지 전송(`clientMsgId` 멱등, 첨부 연결, `bot_dm`/`@mention` 봇 자동 실행) |
| `DELETE` | `/api/v1/messages/rooms/:roomId/messages/:messageId` | 본인 메시지 소프트 삭제 |
| `POST` | `/api/v1/messages/rooms/:roomId/messages/:messageId/reactions` | 이모지 반응 토글 |
| `GET` | `/api/v1/messages/rooms/:roomId/attachments` | 방 첨부 파일 목록 (인스펙터 파일 탭) |
| `POST` | `/api/v1/messages/rooms/:roomId/attachments` | 파일 업로드(Base64 JSON, 최대 15MB, CAS 저장 + 이미지 크기 기록) |
| `GET` | `/api/v1/messages/attachments/:attachmentId/raw` | 멤버십 검증 후 첨부 바이너리 스트리밍 |
| `POST` | `/api/v1/messages/approvals/:approvalId/decision` | 승인 카드 `approve` / `reject` 처리 |
| `GET` | `/api/v1/messages/rooms/:roomId/schedules` | 방에 등록된 봇 자율 일정 목록 |
| `POST` | `/api/v1/messages/rooms/:roomId/schedules` | 봇 자율 일정 등록(`once` / `cron`) |
| `PATCH` | `/api/v1/messages/rooms/:roomId/schedules/:scheduleId` | 일정 수정·활성화 토글 |
| `DELETE` | `/api/v1/messages/rooms/:roomId/schedules/:scheduleId` | 일정 삭제 |
| `POST` | `/api/v1/messages/rooms/:roomId/schedules/:scheduleId/run-now` | 일정 즉시 시험 실행 |

## 4. WebSocket 프로토콜 (`/ws/messages`)

- **인증**: HTTP 업그레이드 요청의 `den_session` 쿠키 또는 `Authorization: Bearer` 토큰으로 `IdentityFacade` 인증. 실패 시 close `4001`.
- **클라이언트 → 서버**:
  - `{ type: "ping" }`
  - `{ type: "typing", roomId, isTyping }`
  - `{ type: "room.read", roomId, seq }`
- **서버 → 클라이언트**:
  - `{ type: "connected", userId, serverTime }`
  - `{ type: "pong", serverTime }`
  - `{ type: "room.updated", room }`
  - `{ type: "message.created", roomId, message }`
  - `{ type: "message.deleted", roomId, messageId }`
  - `{ type: "reaction.updated", roomId, messageId, reactions }`
  - `{ type: "typing", roomId, userId, displayName, isTyping }`
  - `{ type: "read.updated", roomId, userId, lastReadSeq }`
  - `{ type: "bot.start", roomId, runId, botId, botName }`
  - `{ type: "bot.delta", roomId, runId, botId, text }`
  - `{ type: "bot.tool", roomId, runId, botId, toolCall }`
  - `{ type: "bot.approval", roomId, runId, approval }`
  - `{ type: "bot.done", roomId, runId, botId, message }`
  - `{ type: "bot.error", roomId, runId, botId, error }`
  - `{ type: "approval.updated", roomId, approval }`
  - `{ type: "schedule.updated", roomId, schedule }`

## 5. 프론트엔드 설계 (`client/apps/web`)

- **공용 리치 에디터 (`src/shared/ui/rich-editor/`)**:
  - `DenRichDocument`: 온톨로지 상세 문서용 Tiptap 3 편집·보기 컴포넌트(헤딩, 목록, 표, 코드 블록, 링크, 마크다운 양방향 호환).
  - `DenChatComposerEditor`: 채팅 입력 전용 경량 Tiptap 3 에디터(`@멘션` 팝업, `#온톨로지` 팝업, `Enter` 전송 / `Shift+Enter` 줄바꿈, 클립보드 이미지 붙여넣기).
  - `AttachmentDropzone` · `AttachmentCard` · `ImageLightbox`: `react-dropzone` 기반 업로드 큐·미리보기·확대 보기. `ImageLightbox`는 이미지 묶음(`ImageGallery`: 같은 메시지의 이미지 또는 파일 탭의 이미지)과 현재 위치를 받아 앞뒤로 이동하며, 양 끝에서 순환하지 않는다. 같은 메시지의 이미지(최대 10장)는 `useImageSave`가 원본을 모두 받은 뒤 개별 이미지로 저장하며(iOS는 Web Share, 그 외에는 연속 다운로드), 한 장이라도 받지 못하면 저장하지 않는다.
- **통합 메시지 피처 (`src/features/messaging/`)**:
  - 데스크탑(`>= 960px`): 좌측 방 목록(300px) + 중앙 대화방(유동) + 우측 토글 인스펙터(320px, 참여자·파일·일정·봇 정보).
  - 모바일(`< 960px`): `/messages`(목록 + `PhoneBar`) ↔ `/messages/$roomId`(전체 화면 `100dvh`, `PhoneBar` 숨김, 뒤로가기 + 방 헤더 + 가상 스크롤 타임라인 + 하단 고정 컴포저).
