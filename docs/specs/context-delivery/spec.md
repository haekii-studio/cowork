# 기능 명세: Cowork 관리형 컨텍스트·스킬 배포 (`context-delivery`)

## 1. 목적과 사용자

- **대상 사용자**: 프로젝트 저장소에서 AI 에이전트와 협업하는 모든 팀원(**빌더**) 및 조직 규칙을 관리하는 **운영자(`owner`/`admin`)**
- **핵심 가치**: 별도 전역 플러그인 설치 없이 `git pull`만으로 팀 전체가 동일한 버전의 규칙(`docs/guides/*`)과 스킬(`.agents/skills/*`)을 공유하고, Cowork을 통해 온보딩 · 버전 검진 · 업데이트 · 프리징 · 역기여(Upstream)를 일관되게 수행한다.

## 2. 핵심 유스케이스 (Use-Case 3.0)

### UC-1: 프로젝트 온보딩 및 규칙·스킬 채택
1. 빌더가 프로젝트에서 에이전트에게 Cowork 기반 온보딩을 요청한다.
2. 에이전트가 저장소 신호(기술 스택, 폴더 구조, 주요 패키지)를 모아 `den_recommend_context`를 호출한다.
3. Cowork은 카탈로그의 승인된 `guide` · `skill` · `bundle`과 추천 사유를 반환한다.
4. 빌더가 채택 항목을 승인하면 에이전트가 `den_pull_context`를 호출해 파일 본문, `AGENTS.md` 관리 라우팅 블록, `.agents/context.lock.json` 갱신본을 받아 Git에 기록한다.
5. Cowork은 `project_context_bindings`에 해당 프로젝트의 채택 버전·해시·`tracked` 상태를 기록한다.

### UC-2: 검진 및 버전 업데이트 제안
1. 빌더가 검진을 요청하거나 새 작업 시작 시 에이전트가 `.agents/context.lock.json`과 로컬 파일 해시를 모아 `den_check_drift`를 호출한다.
2. Cowork은 각 항목을 `up_to_date` / `outdated` / `drifted` / `frozen`으로 판정한다.
3. `outdated` 항목은 변경 요약(changelog)과 함께 최신 버전 업데이트를 제안한다.
4. `drifted` 항목은 로컬 수정 사실을 알리고 ① 프리징, ② 역기여 제안, ③ 3-way 병합(base/latest 스냅샷 제공) 선택지를 제시한다.

### UC-3: 프로젝트 전용 프리징 (`frozen`)
1. 프로젝트 특수성 때문에 조직 규칙을 독자 수정해 유지해야 하면 빌더가 `den_freeze_context(key, reason)`을 호출한다.
2. Cowork은 해당 프로젝트 바인딩을 `frozen`으로 전환하고 사유를 기록한다. 이후 검진에서 덮어쓰기를 강요하지 않고 새 버전 출시 사실만 참고로 알린다.

### UC-4: 현장 개선의 조직 표준 역기여 (`upstream`)
1. 프로젝트에서 개선한 가이드·스킬을 전사에 공유하고 싶으면 빌더가 `den_propose_upstream`으로 수정 본문과 요약을 제출한다.
2. Cowork은 `catalog_proposals`에 대기 제안을 생성한다.
3. 운영자가 웹 UI(`/admin/governance`)에서 현재 버전과 제안본의 Diff를 검토한 뒤 새 버전 번호와 변경 로그를 입력해 승인하면, `catalog_items`와 `catalog_item_revisions`에 즉시 새 버전이 발행되고 다른 프로젝트들의 검진에서 업데이트 대상으로 표시된다.

### UC-5: 웹 UI 카탈로그 작성·버전 발행 및 프로젝트 현황판
1. 운영자는 `/catalog`에서 `guide` · `skill` · `bundle`을 직접 생성·편집하고 새 버전(`version` + `changelog`)을 발행할 수 있다.
2. 운영자는 `/admin/projects`에서 프로젝트별로 채택된 규칙·스킬의 버전과 `up_to_date` / `outdated` / `drifted` / `frozen` 상태를 한눈에 확인한다.

## 3. 수용 조건
- [ ] `guide` 유형 카탈로그 항목 생성·수정 시 `catalog_item_revisions`에 버전 스냅샷과 해시가 자동 기록된다.
- [ ] Remote MCP 5종 도구(`den_recommend_context`, `den_pull_context`, `den_check_drift`, `den_freeze_context`, `den_propose_upstream`)가 프로젝트 2중 격리 가드 안에서 정상 동작한다.
- [ ] 역기여 제안 생성 → 운영자 Diff 검토 → 승인 및 새 버전 발행 → 타 프로젝트 `outdated` 판정까지 일관되게 동작한다.
- [ ] `server/` 11개 AST 경계 규칙 포함 `pnpm check`와 `web/` `pnpm check`가 모두 통과한다.
