# ADR-0004: Den 기반 관리형 컨텍스트·스킬 배포 (`.agents/context.lock.json`)

- 상태: 승인됨
- 작성일: 2026-12-18

## 맥락

외부 전역 플러그인(`~/.gemini/config/plugins/` 등)에 개발·협업 규칙과 스킬을 두면 중앙 갱신은 쉽지만, 프로젝트 Git 이력에 어느 시점에 어떤 버전의 규칙을 적용했는지 남지 않으며 신규 팀원(빌더)이 저장소를 클론해도 별도 플러그인을 설치하지 않으면 규칙이 작동하지 않는다. 반대로 문서를 단순 복사해 두면 프로젝트마다 규칙이 빠르게 낡고(Drift), 현장에서 검증된 개선이 조직 표준으로 환류되지 않는다.

또한 Den은 화이트라벨 셀프호스팅을 지원하므로 저장소 내부에 특정 제품명 점폴더(`.den/`)나 회사명별 동적 폴더를 만들지 않고 중립적인 표준 경로를 유지해야 한다.

## 결정

1. **Den 단일 원본(Control Plane)으로 완전 전환**: 외부 전역 플러그인 이중 관리를 폐기하고, 조직의 모든 정적 가이드(`guide`)·절차 스킬(`skill`)·스택 번들(`bundle`)을 Den 마켓스토어(`catalog`)에서 단일 버전 관리한다.
2. **표준 `.agents/` 폴더 통합 및 `.agents/context.lock.json` 도입**:
   - 프로젝트 Git 루트에 제품명 점폴더를 두지 않는다.
   - 상시 규칙(`guide`)은 `docs/guides/<slug>.md`에 배치하고 `AGENTS.md`의 관리 블록(`<!-- managed:context:start --> ... <!-- managed:context:end -->`)으로 강제 라우팅한다.
   - 절차·역량 스킬(`skill`)은 `.agents/skills/<slug>/`에 배치한다.
   - 버전·원본 해시(`baseHash`)·상태(`tracked | frozen`)·프로젝트 식별 정보는 `.agents/context.lock.json` 단일 파일로 Git에 커밋한다. 기존 `.den-project.json` 마커는 하위 호환으로 함께 인식한다.
3. **버전 스냅샷과 4상태 드리프트 판정**:
   - `catalog_items`에 `"guide"` 유형을 1급 항목으로 추가하고, 버전별 불변 스냅샷 테이블(`catalog_item_revisions`)을 유지한다.
   - 락파일의 `baseHash`, 로컬 현재 파일 해시, 서버 최신 버전을 대조해 `up_to_date` · `outdated` · `drifted` · `frozen` 4상태를 판정한다.
4. **프로젝트별 프리징(Freeze) 및 역기여(Upstream) 승인 흐름**:
   - 로컬 수정이 감지되면 팀원(빌더)은 ① 프로젝트 전용 **프리징(`frozen`)**, ② 조직 표준 개선 **역기여 제안(`catalog_proposals`)**, ③ **3-way 병합** 중 선택한다.
   - 역기여 제안은 운영자 검토 큐(`/admin/governance`)에서 Diff 검토 후 승인 시 즉시 새 버전으로 승격·발행된다.
5. **무설치 Remote MCP 5종 도구 우선 제공**:
   - 로컬 PC에 별도 CLI를 강제하지 않고, 프로젝트 `.mcp.json`의 Remote MCP(`/mcp?project=<slug>`)에 `den_recommend_context`, `den_pull_context`, `den_check_drift`, `den_freeze_context`, `den_propose_upstream` 5개 도구를 제공한다.

관련 명세: [관리형 컨텍스트·스킬 배포 명세](../specs/context-delivery/spec.md), [구현 설계](../specs/context-delivery/design.md)

## 검토한 대안

- **외부 플러그인 + Den 이중 운영**: 양쪽 저장소에 동일 규칙을 중복 관리해야 해 유지보수 비용과 버전 괴리가 커져 기각.
- **`.den/lock.json` 제품명 고정 폴더**: 화이트라벨 셀프호스팅 시 회사 저장소에 제품명이 노출되고 `.agents/`와 점폴더가 이원화되어 기각.
- **회사명별 동적 폴더(`.haekii/` 등)**: 워크스페이스 브랜딩 이름 변경 시 모든 저장소 경로가 깨지므로 기각.
