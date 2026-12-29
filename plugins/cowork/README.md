# Cowork 기본 플러그인 (`plugins/cowork`)

모든 프로젝트에서 Cowork 워크스페이스의 지식베이스·규칙·스킬·카탈로그를 안전하게 연결해 쓰는 **기본 플러그인**입니다.  
Claude Code · Codex · Antigravity 3종 공용 규격을 지원합니다.

## 포함 스킬 (4종)

| 스킬 | 역할 |
| --- | --- |
| `cowork` | Remote MCP(`/mcp`) 연결, 프로젝트 폴더 격리, `cowork_init_project` 온보딩 및 하위 스킬 안내 |
| `knowledge` | 지식베이스 조회(`pinned` · 검색 · 영향도), 작업 중 자동 초안 제안, 저장소 스캔 일괄 제안 |
| `context-sync` | `.agents/context.lock.json` 기반 가이드·스킬 추천, 내려받기, 드리프트 점검, 프리징, 역기여 |
| `catalog` | 승인된 가이드·스킬·MCP 명세·번들 검색 및 상세 파일 온디맨드 조회 |

## 연결 템플릿

셀프호스트 환경마다 워크스페이스 주소가 다르므로, 기본 플러그인은 깨진 주소를 넣지 않고 [`templates/mcp.example.json`](templates/mcp.example.json) 템플릿만 제공합니다.  
프로젝트 루트에 `.mcp.json`(Git 제외)을 두고 본인 워크스페이스 주소와 토큰 환경변수 참조를 넣어 연결하세요.

- **토큰 주의**: 실제 토큰·비밀번호는 `.mcp.json`·코드·커밋에 남기지 않고 환경변수(`<COWORK_TOKEN>`)로 관리합니다.
- **확장 제작 시**: Cowork 안에서 동작하는 미니앱·통합 플러그인(`app+skill`)을 만들 때는 `plugins/cowork-builder` 플러그인을 추가로 활성화합니다.
