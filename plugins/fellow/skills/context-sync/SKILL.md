---
name: context-sync
description: "프로젝트의 .agents/context.lock.json 기준으로 팀 가이드(docs/guides/*)와 스킬(.agents/skills/*)을 추천·채택(fellow_recommend_context · fellow_pull_context), 드리프트 검진(fellow_check_drift), 프리징(fellow_freeze_context), 개선안 역기여(fellow_propose_upstream)할 때 사용한다."
---

# Fellow 프로젝트 컨텍스트 동기화 (`context-sync`)

프로젝트 저장소의 `.agents/context.lock.json`을 단일 기준표로 삼아, 팀 가이드와 스킬의 채택·버전 검진·독자 유지(프리징)·개선안 역기여를 처리합니다.

## 0. 2차 격리 가드 확인

전역 MCP로 연결된 경우 저장소 루트의 `.fellow-project.json`(레거시 `.cowork-project.json`) 또는 `.agents/context.lock.json`에서 비비밀 `project_context: { project }`를 읽어 아래 모든 도구 호출에 함께 전달합니다. 표식 파일이 없는 개인·외부 저장소에서는 호출하지 않습니다.

## 1. 작업별 호출 순서

### A. 스택 맞춤 가이드 · 스킬 추천 (`fellow_recommend_context`)
1. `package.json`, 프레임워크 설정, 주요 폴더 경로를 읽어 `stacks`, `files`, `keywords`, 기존 `existing_keys`를 수집합니다.
2. `fellow_recommend_context`를 호출해 추천 목록과 이유를 사용자에게 보여 주고 채택할 `canonicalKey`를 확정합니다.

### B. 채택 · 업데이트 (`fellow_pull_context`)
1. 확정한 `canonical_keys` 배열로 `fellow_pull_context`를 호출합니다.
2. 반환된 파일을 각 `targetPath`(`docs/guides/*` 또는 `.agents/skills/*`)에 기록하고 `.agents/context.lock.json`을 갱신합니다.
3. `.agents/skills/`만 Git으로 추적하고, 도구별 심링크(`.claude/skills/`, `.cursor/skills/`, `.codex/skills/`)는 `.gitignore`에 둔 채 연결합니다.

### C. 드리프트 검진 (`fellow_check_drift`)
1. `.agents/context.lock.json`의 각 항목(`canonicalKey`, `version`, `baseHash`, `mode`, `targetPath`)과 현재 디스크 파일의 `observedHash`를 계산합니다.
2. `fellow_check_drift`를 호출해 최신 버전 출시·로컬 수정 충돌·프리징 상태를 보고합니다.

### D. 독자 유지 · 해제 (`fellow_freeze_context`)
- 이 프로젝트만의 예외로 중앙 업데이트를 당분간 받지 않을 때 `canonical_key`와 `reason`으로 프리징합니다. 해제할 때는 `unfreeze: true`로 호출합니다.

### E. 개선안 역기여 (`fellow_propose_upstream`)
- 프로젝트에서 검증된 가이드·스킬 개선안을 중앙 카탈로그로 올릴 때 `canonical_key`, `base_version`, `content_body`(또는 `files` 변경분), `summary`를 전달합니다.

## 2. 완료 점검

- `.agents/context.lock.json`과 실제 파일(`docs/guides/*`, `.agents/skills/*`)의 상태가 일치하는가?
- 도구별 임시 스킬 링크 폴더가 Git 변경 사항에 섞이지 않았는가?
- `fellow_check_drift` 결과가 예상 상태(`up-to-date` 또는 의도된 `frozen`)인가?
