# Phase 2 (v0.2) 개인 비서 런타임 · 프로바이더 키 · 외부 MCP 경계

## 맥락

Phase 2에서 사원별 1:1 개인 비서를 도입하려면 프로바이더 중립 LLM 실행, 조직 환경변수와 운영자 UI 설정의 공존, 개인 장기 기억 격리, 마켓스토어 외부 MCP 연결 시 보안 경계를 되돌리기 어려운 수준에서 먼저 확정해야 한다.

## 결정

1. **하이브리드 LLM 프로바이더 관리**: 서버 환경변수(`DEN_LLM_PROVIDER`, `DEN_LLM_MODEL`, `DEN_LLM_API_KEY`, `DEN_LLM_BASE_URL`)를 기본 폴백으로 두고, 운영자가 관리 화면에서 추가·전환하는 프로바이더 설정은 `llm_providers` 테이블에 **AES-256-GCM**(`DEN_SECRET_KEY` 또는 `SESSION_SECRET` 기반 HKDF 파생 키)으로 암호화 저장한다. 저장된 API 키 평문은 응답으로 재노출하지 않고 마스킹 요약만 반환한다.
2. **Vercel AI SDK 4종 프로바이더 어댑터 격리**: `AgentRuntimePort` 인터페이스를 `modules/assistant/domain/`에 순수 계약으로 두고, Vercel AI SDK(`ai`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai-compatible`) 구현체는 `modules/assistant/infrastructure/`에 격리한다.
3. **내부 코어 직접 호출 vs 원격 승인 MCP 제한**: 온톨로지·카탈로그·피드·개인 기억은 MCP 없이 NestJS `*Facade`와 내부 리포지토리로 직접 호출한다. 외부 확장 도구는 마켓스토어에 `verified` 상태로 등록된 `http`/`sse` 원격 MCP만 `@ai-sdk/mcp`로 연결하며, DNS·IP·리다이렉트 SSRF 차단을 적용한다. `stdio` 로컬 프로세스 실행은 컨테이너 격리·보안 경계 때문에 Phase 3 샌드박스 워커로 이연한다.
4. **쓰기 도구 2단계 승인**: 읽기 도구는 런타임 루프에서 자동 실행하고, 외부 상태 변경(레이어 1 초안 제안 `ontology_propose_change`, 피드 게시 `feed_publish_post`)은 즉시 실행하지 않고 `assistant_approvals` 대기 레코드를 생성해 사용자가 채팅 화면 승인 카드로 확인한 뒤 실행한다.
5. **전용 `/assistant` 화면과 개인 기억 격리**: 1:1 개인 비서는 워크스페이스 전용 라우트(`/assistant`)와 하단 바 바로가기로 진입하며, `assistant_memories`와 `assistant_threads`는 `scope = 'personal'` + `owner_user_id` 조건으로 타 사용자 접근을 구조적으로 차단한다.

관련 명세: [1:1 개인 비서](../specs/personal-assistant/spec.md), [구현 설계](../specs/personal-assistant/design.md)

## 검토한 대안

- **환경변수 전용 LLM 설정**: 단순하지만 운영 중 모델·프로바이더 전환마다 컨테이너 재기동이 필요해 기각.
- **사용자별 BYOK 우선**: 전사 온보딩 장벽이 높아 조직 공용 설정을 기본으로 채택(개인 BYOK는 추후 확장 가능).
- **서버 컨테이너 내부 `stdio` MCP 직접 실행**: 임의 명령 실행·프로세스 자원 고갈·권한 상승 위험이 커서 Phase 3 샌드박스 워커 단계로 이연.
- **오버레이 드로어 전용 UI**: 세션 이력, 도구 호출·승인 카드, 장착 스킬·기억 관리를 동시에 보여 주기 좁아 전용 `/assistant` 화면을 채택.
