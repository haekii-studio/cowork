# Fellow 기본 플러그인 (`plugins/fellow`)

모든 프로젝트에서 Fellow 워크스페이스의 지식베이스·규칙·스킬·카탈로그를 안전하게 연결해 쓰는 **기본 플러그인**입니다.  
Claude Code · Codex · Antigravity 3종 공용 규격을 지원합니다.

## 포함 스킬 (4종)

| 스킬 | 역할 |
| --- | --- |
| `fellow` | Remote MCP(`/mcp`) 연결, 프로젝트 폴더 격리, `fellow_init_project` 온보딩 및 하위 스킬 안내 |
| `knowledge` | 지식베이스 조회(`pinned` · 검색 · 영향도), 작업 중 자동 초안 제안, 저장소 스캔 일괄 제안 |
| `context-sync` | `.agents/context.lock.json` 기반 가이드·스킬 추천, 내려받기, 드리프트 점검, 프리징, 역기여 |
| `catalog` | 승인된 가이드·스킬·MCP 명세·번들 검색 및 상세 파일 온디맨드 조회 |

## 설치 · 업데이트

### Claude Code

```bash
claude plugin marketplace add haekii-studio/fellow
claude plugin install fellow@fellow
# 업데이트
claude plugin marketplace update fellow
```

### Codex

```bash
codex plugin marketplace add haekii-studio/fellow --ref main
codex plugin add fellow@fellow
# 업데이트
codex plugin marketplace update fellow
```

### Antigravity

- `haekii-studio/fellow` 저장소의 `plugins/fellow` 폴더를 `~/.gemini/config/plugins/fellow`에 배치·갱신하고, 같은 폴더의 `mcp_config.json`에 `"serverUrl": "<워크스페이스>/mcp"`를 지정합니다.

## 인증 원칙

셀프호스트 환경마다 워크스페이스 주소가 다르므로, 기본 플러그인은 깨진 주소를 넣지 않고 [`templates/mcp.example.json`](templates/mcp.example.json) 템플릿만 제공합니다.

- **권장(OAuth 2.1 브라우저 로그인)**: 헤더나 토큰 없이 URL만 등록하면 첫 호출 시 브라우저 로그인·동의 화면이 자동으로 열립니다.
- **CI · 헤드리스 예외(PAT)**: 브라우저 로그인을 못 쓰는 자동화 환경에서만 환경변수 참조(`${FELLOW_TOKEN}`)를 사용하고, 실제 토큰 원문은 파일·커밋·채팅에 절대 남기지 않습니다.
- **확장 제작 시**: Fellow 안에서 동작하는 미니앱·통합 플러그인(`app+skill`)을 만들 때는 `plugins/fellow-builder` 플러그인을 추가로 활성화합니다.
