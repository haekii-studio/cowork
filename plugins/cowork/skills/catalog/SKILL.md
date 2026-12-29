---
name: catalog
description: "Cowork 워크스페이스 카탈로그에서 승인된 가이드·스킬·MCP 명세·번들을 검색하거나 스킬 하위 파일 및 MCP 연결 명세를 가져올 때(catalog_search · catalog_get_skill · catalog_get_mcp_spec) 사용한다."
---

# Cowork 카탈로그 탐색 (`catalog`)

프로젝트에 파일을 직접 내려받기 전에, 워크스페이스에 승인·등록된 가이드·스킬·MCP 명세·번들을 검색해 필요한 문서만 온디맨드로 열람합니다.

## 1. 작업별 도구 매핑

| 목적 | 호출 도구 | 주요 인자 |
| --- | --- | --- |
| 목록 검색 | `catalog_search` | `q?`, `type?`(`guide` \| `skill` \| `mcp` \| `bundle`), `audience?`(`dev` \| `ops` \| `docs` \| `all`), `tags?`, `limit?` |
| 스킬 본문 · 하위 파일 조회 | `catalog_get_skill` | `slug`, `file_path?`(예: `references/components.md`) |
| 승인된 MCP 명세 조회 | `catalog_get_mcp_spec` | `canonical_key`(예: `mcp.github` 또는 `github`) |

## 2. 탐색 원칙

1. **검색 → 좁히기 → 필요한 파일만 열기**: `catalog_search`로 후보를 찾고, 스킬 전체를 한꺼번에 읽지 않고 `SKILL.md`를 먼저 읽은 뒤 필요한 `references/*`만 `file_path`로 추가 조회합니다.
2. **프로젝트 영구 채택은 `context-sync`로 전환**: 단발 참조가 아니라 저장소에 계속 적용할 가이드·스킬이면 `context-sync` 스킬(`cowork_pull_context`)로 `.agents/context.lock.json`에 등록합니다.
3. **신뢰 경계**: 카탈로그에 등록되지 않은 외부 MCP·스크립트를 임의로 설치·실행하지 않습니다.
