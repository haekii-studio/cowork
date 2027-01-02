# 구현 설계: Fellow 관리형 컨텍스트·스킬 배포 (`context-delivery`)

## 1. 데이터베이스 (`0005_context_delivery.sql`)

- `catalog_items.item_type`: 기존 `'skill' | 'mcp' | 'bundle'`에 `'guide'` 추가 (`text` 컬럼이므로 별도 enum DDL 없이 앱·도메인 계층에서 확장)
- `catalog_item_revisions`: 버전별 불변 스냅샷 (`id`, `catalog_item_id`, `version`, `content_hash`, `content_body`, `files_json`, `changelog`, `created_by`, `created_at`) — `(catalog_item_id, version)` 유니크 인덱스
- `project_context_bindings`: 프로젝트별 채택 상태 (`id`, `project_id`, `catalog_item_id`, `target_path`, `locked_version`, `base_hash`, `last_observed_hash`, `mode ('tracked'|'frozen')`, `frozen_reason`, `drift_status`, `last_synced_at`, `last_checked_at`, `updated_at`) — `(project_id, catalog_item_id)` 유니크 인덱스
- `catalog_proposals`: 역기여 개선 제안 (`id`, `target_item_id`, `source_project_id`, `base_version`, `proposed_content_body`, `proposed_files_json`, `summary`, `status ('pending'|'approved'|'rejected')`, `published_version`, `review_note`, `proposed_by`, `reviewed_by`, `reviewed_at`, `created_at`)

## 2. 모듈 경계 (`server/src/modules/catalog/` · `server/src/modules/mcp/`)

- `catalog/domain/delivery/`:
  - `catalog-item-revision.ts`, `project-context-binding.ts`, `catalog-proposal.ts` (모두 `EntityData<T>` + `readonly` + `private assign()`)
  - `context-delivery.repository.ts` 포트
- `catalog/application/delivery/`:
  - `context-delivery.service.ts` (`TX_MANAGER_TOKEN` + `CLOCK_TOKEN` + `ContextDeliveryQuery`)
  - `context-delivery.controller.ts` (웹 UI용 REST API: 버전 이력 조회, 새 버전 발행, 프로젝트 바인딩 현황, 역기여 목록·상세 Diff·승인/반려)
  - `context-delivery.requests.ts`
- `catalog/catalog.facade.ts`:
  - MCP에서 호출할 공개 계약 5종(`recommendContext`, `pullContext`, `checkDrift`, `freezeContext`, `proposeUpstream`) 추가
- `mcp/application/mcp-server.factory.ts`:
  - `CatalogFacade`를 통해 5종 Remote MCP 도구 노출 및 `.agents/context.lock.json` 우선 안내(기존 `.den-project.json` 하위 호환 유지)

## 3. `.agents/context.lock.json` 형식 및 `AGENTS.md` 관리 블록

- 파일 경로: `.agents/context.lock.json`
- 기본 배치 경로:
  - `guide`: `docs/guides/<slug>.md`
  - `skill`: `.agents/skills/<slug>` (`SKILL.md` + `references/*`)
- `AGENTS.md` 관리 블록:
  - `<!-- managed:context:start -->` ~ `<!-- managed:context:end -->` 사이에 상시 필수 읽기 대상인 `guide`(`docs/guides/*`) 목록 표만 생성해 반환한다.
  - 스킬(`.agents/skills/*`)은 각 에이전트 런타임의 온디맨드(Progressive Disclosure) 탐색에 맡기고 `AGENTS.md`에 중복 기재하지 않으며, Claude Code 등 별도 경로를 쓰는 도구는 로컬 심링크/정션(`.claude/skills/<slug>` → `.agents/skills/<slug>`, `.gitignore` 제외)으로 연결한다.
