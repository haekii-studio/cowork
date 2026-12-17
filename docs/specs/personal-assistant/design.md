# 1:1 개인 비서 구현 설계

## 1. 모듈 경계와 의존 방향

`server/src/modules/assistant/` 바운디드 컨텍스트를 추가한다.

- **허용 의존 방향**: `assistant` → `identity`, `ontology`, `catalog`, `feed` (모두 각 컨텍스트 루트 `index.ts` 공개 계약 `*Facade`만 참조)
- **공통 보안 유틸 (`shared/security/`)**:
  - `ssrf-guard.ts`: `feed` 링크 프리뷰와 `assistant` 원격 MCP 연결이 공유하는 DNS·IPv4/IPv6 사설 대역·메타데이터·리다이렉트 SSRF 차단기
  - `secret-box.ts`: `AES-256-GCM` 암복호화(키 파생은 `DEN_SECRET_KEY ?? SESSION_SECRET` HKDF-SHA256)

## 2. 데이터 모델 (`server/drizzle/0003_assistant.sql`)

| 테이블 | 역할 | 핵심 제약 |
| --- | --- | --- |
| `llm_providers` | 조직 LLM 프로바이더 설정 | `provider_type` (`openai` \| `anthropic` \| `google` \| `openai_compatible`), `api_key_encrypted`, `api_key_hint`, `is_default` |
| `assistant_profiles` | 사원별 개인 비서 프로필 | `scope = 'personal'`, `owner_user_id` 유니크, 이름 · 시스템 지침 · 선호 모델 |
| `assistant_equipments` | 장착된 스킬 · 원격 MCP | `(profile_id, item_type, canonical_key)` 유니크 |
| `assistant_memories` | 개인 장기 기억 | `scope = 'personal'`, `owner_user_id`, `category`, `content`, `importance`, `deleted_at` |
| `assistant_threads` | 1:1 대화 스레드 | `owner_user_id`, `title`, `rolling_summary`, `summarized_until_seq`, `deleted_at` |
| `assistant_messages` | 스레드 메시지 · 도구 호출 로그 | `(thread_id, seq)` 유니크, `role` (`user` \| `assistant`), `content`, `tool_calls` JSONB |
| `assistant_approvals` | 쓰기 도구 승인 카드 | `owner_user_id`, `thread_id`, `tool_name`, `tool_args` JSONB, `status` (`pending` \| `executed` \| `rejected` \| `failed`), `result_summary` |

## 3. 4층 컨텍스트 관리 (`ContextBudgetPolicy`)

1. **고정 시스템 층**: 개인 비서 역할 + 사용자 지침 + 장착 스킬 이름·설명 목록(점진적 공개, 본문은 `catalog_get_skill` 도구로 지연 로드)
2. **동적 검색 층**: 현재 질문 키워드로 검색한 개인 장기 기억 상위 8건 + 관련 레이어 1 온톨로지 요약 상위 6건
3. **대화 이력 압축 층**: 최근 12개 메시지는 원문 유지, 이전 턴은 `rolling_summary`로 누적 압축
4. **루프 중간 정리 층**: Vercel AI SDK `prepareStep` 훅에서 직전 단계의 긴 도구 출력(`> 2400자`)을 요약·절단해 토큰 폭주 방지

## 4. 도구 구성 (코어 `*Facade` 직접 호출 + 원격 승인 MCP)

- **자동 실행 읽기/개인 기억 도구**:
  - `ontology_search`, `ontology_get`, `ontology_impact` (`OntologyFacade`)
  - `catalog_search`, `catalog_get_skill` (`CatalogFacade`)
  - `memory_search`, `memory_save` (소유자 개인 기억 전용)
  - 장착된 원격 `verified` `http`/`sse` MCP 도구 (`ExternalMcpClientPort` ← `@ai-sdk/mcp` + `SsrfGuard`)
- **2단계 승인 쓰기 도구**:
  - `ontology_propose_change`: 승인 시 `OntologyFacade.proposeChange` 호출(`needs-review` 초안 생성)
  - `feed_publish_post`: 승인 시 `FeedFacade.publishSystemPost` 호출(에이전트 보고·소식 게시)

## 5. HTTP API 및 SSE 계약

| 엔드포인트 | 역할 | 권한 |
| --- | --- | --- |
| `GET /api/v1/assistant/profile` | 개인 비서 프로필 · 활성 LLM 상태 · 장착 목록 조회 | 로그인 사원 |
| `PATCH /api/v1/assistant/profile` | 개인 비서 이름 · 지침 · 선호 프로바이더 수정 | 로그인 사원 |
| `POST /api/v1/assistant/equipments` / `DELETE /api/v1/assistant/equipments/:canonicalKey` | 스킬 · 원격 MCP 장착/해제 | 로그인 사원 |
| `GET/POST/DELETE /api/v1/assistant/memories` | 개인 장기 기억 목록·추가·삭제 | 본인 전용 |
| `GET/POST/DELETE /api/v1/assistant/threads` | 1:1 대화 스레드 목록·생성·삭제 | 본인 전용 |
| `GET /api/v1/assistant/threads/:threadId` | 스레드 상세(메시지 + 승인 카드 목록) | 본인 전용 |
| `POST /api/v1/assistant/threads/:threadId/messages/stream` | SSE 스트리밍 대화 (`text-delta`, `tool-call`, `tool-result`, `approval-required`, `done`, `error`) | 본인 전용 |
| `POST /api/v1/assistant/approvals/:approvalId/decision` | 쓰기 작업 승인(`approve`) 또는 거절(`reject`) | 본인 전용 |
| `GET/POST/PATCH/DELETE /api/v1/admin/llm-providers` | 조직 LLM 프로바이더 관리 | `owner`, `admin` |

## 6. 프론트엔드 배치 (`web/`)

- `/assistant`: 3영역 적응형 화면(좌측 스레드 목록, 중앙 스트리밍 대화 + 도구 호출·승인 카드, 우측 접이식/모바일 바텀시트 장착 스킬·원격 MCP·개인 기억 패널)
- `/admin/llm`: 운영자용 LLM 프로바이더 등록·활성 전환·삭제 화면
- `app-shell.tsx`: 하단 바 `AI 비서` 버튼을 `/assistant` 링크로 연결하고 워크스페이스 메뉴에 `AI 비서` 추가
