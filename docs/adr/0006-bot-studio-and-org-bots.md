# ADR 0006: 봇 스튜디오(조직 봇 · 개인 멀티 봇) 및 토큰·비용 텔레메트리

- **상태**: 채택 (Accepted)
- **일자**: 2026-12-19
- **관련 ADR**: [ADR 0003: Phase 2 개인 비서](0003-phase2-personal-assistant.md)

## 맥락

초기 Phase 2(`0003_assistant.sql`)에서는 `assistant_profiles`에 사용자당 1개의 개인 비서만 허용하는 유니크 제약(`uq_assistant_profiles_personal_owner`)을 두어, 팀원이 용도별 개인 봇을 나누거나 조직 관리자가 전 직원 공용 봇(온보딩 · 보안 검토 · 릴리스 브리핑 등)을 만들어 배포할 수 없었습니다. 또한 봇의 캐릭터 외형, 장착 도구, 메모리 용량, LLM 토큰·API 추정 비용을 한눈에 관리하는 스튜디오 화면이 필요해졌습니다.

## 결정

1. **조직 봇(`scope = 'org'`)과 개인 멀티 봇(`scope = 'personal'`) 공존**:
   - `uq_assistant_profiles_personal_owner` 제약을 제거하고 `is_default`, `deleted_at` 컬럼을 추가합니다.
   - **조직 봇**: `owner`/`admin`이 생성·편집·삭제하며, 모든 팀원이 대화할 수 있습니다. 루틴(Routine) 실행 시 팀 피드(`agent_report`)에 봇 명의로 요약 보고서를 게시할 수 있습니다.
   - **개인 봇**: 모든 사용자가 용도별 개인 봇을 여러 개 생성·꾸미기·삭제할 수 있습니다(마지막 기본 개인 봇 삭제는 방지). 개인 봇·대화·기억은 소유자 본인에게만 엄격히 격리합니다.
2. **봇 외형 · 루틴 메타데이터**:
   - `assistant_profiles`에 `description`, `avatar_shape`, `avatar_color`, `avatar_url`, `routines(jsonb)`를 추가합니다.
   - 봇 캐릭터는 벡터 SVG 프리셋(16종 모양 × 10종 색상)을 기본 제공하며 커스텀 이미지 URL도 지원합니다.
3. **봇 단위 메모리 분리 및 용량 지표**:
   - `assistant_memories.profile_id`를 추가해 각 봇의 기억을 분리 관리하고, 기존 개인 기억은 소유자의 기본 개인 봇으로 마이그레이션합니다.
   - 봇별 기억 용량(항목 수 / 문자 수 대비 예산)을 `UsageCostPolicy` 기준으로 집계해 스튜디오에 표시합니다.
4. **메시지 단위 토큰 · API 추정 비용 텔레메트리**:
   - `assistant_messages`에 `input_tokens`, `output_tokens`, `estimated_cost_usd` 컬럼을 추가합니다.
   - `VercelAiAgentRuntime`이 `finish` 이벤트에서 모델 사용량(`totalUsage`)을 추출하고, 프로바이더가 사용량을 생략한 경우에도 문자 수 기반 보수적 추정치를 기록합니다.
   - 순수 도메인 정책 `UsageCostPolicy`가 모델별 단가표로 USD 추정 비용을 계산해 최근 30일 일별·모델별 통계를 제공합니다.
5. **하위 호환성 유지**:
   - 기존 `/api/v1/assistant/profile`, `/equipments`, `/memories`, `/threads` 엔드포인트는 사용자의 기본 개인 봇을 대상으로 그대로 동작하며, 멀티 봇 API(`/api/v1/assistant/bots/*`)를 병행 제공합니다.

## 결과

- 운영자는 조직 단위 전문 봇과 피드 보고 루틴을 웹 스튜디오에서 직접 제작해 전사에 배포할 수 있습니다.
- 팀원은 업무 성격에 맞는 개인 봇을 여러 개 만들고 캐릭터·도구·메모리·API 사용 비용을 투명하게 관리할 수 있습니다.
