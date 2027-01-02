# Fellow Remote MCP 연결 · 멀티 워크스페이스 격리 가이드

## 1. 공식 플러그인 설치 및 OAuth 2.1 원클릭 브라우저 로그인 (권장)

`https://fellow.example.com`을 실제 워크스페이스 주소로, `fellow`를 워크스페이스별 서버 별칭(예: `fellow-acme`, `fellow-studio`)으로 바꿔 사용합니다.
헤더나 토큰 없이 URL만 등록하면 첫 호출 시 브라우저 로그인·권한 승인 창이 자동으로 열립니다(PKCE S256 · DCR).

### Claude Code

```bash
# 공식 플러그인 설치 (업데이트: claude plugin marketplace update fellow)
claude plugin marketplace add haekii-studio/fellow
claude plugin install fellow@fellow

# 워크스페이스 OAuth 2.1 MCP 연결
claude mcp add --transport http fellow https://fellow.example.com/mcp
```

### 프로젝트 로컬 `.mcp.json` (Claude Code · 표준 Streamable HTTP)

```json
{
  "mcpServers": {
    "fellow": {
      "type": "http",
      "url": "https://fellow.example.com/mcp"
    }
  }
}
```

### Codex

```bash
# 공식 플러그인 설치 (업데이트: codex plugin marketplace update fellow)
codex plugin marketplace add haekii-studio/fellow --ref main
codex plugin add fellow@fellow

# 워크스페이스 OAuth 2.1 MCP 연결
codex mcp add fellow https://fellow.example.com/mcp
```

### Antigravity (`~/.gemini/config/plugins/fellow` · `mcp_config.json`)

- `haekii-studio/fellow` 저장소의 `plugins/fellow` 폴더를 `~/.gemini/config/plugins/fellow`에 배치하거나 최신 버전으로 갱신합니다.
- `mcp_config.json`에는 `url`이 아니라 **`serverUrl`** 키를 사용합니다.

```json
{
  "mcpServers": {
    "fellow": {
      "serverUrl": "https://fellow.example.com/mcp"
    }
  }
}
```

## 2. CI · 헤드리스 · OAuth 미지원 환경용 PAT 연결 (선택)

브라우저 로그인을 사용할 수 없는 자동화 환경에서만 PAT를 발급해 환경 변수 참조로 연결합니다. 파일·커밋·채팅에 토큰 원문을 적지 않습니다.

```bash
codex mcp add fellow https://fellow.example.com/mcp \
  --bearer-token-env-var FELLOW_TOKEN
```

| 스코프 | 허용 범위 |
| --- | --- |
| `mcp:read` | Remote MCP(`/mcp`) 연결 |
| `ontology:read` | 지식베이스 조회 · 영향도 분석 |
| `ontology:propose` | 지식베이스 신규·수정 초안 제안(`needs-review`) |
| `ontology:write` | 지식베이스 즉시 생성·수정·교체 (`knowledge.write` 권한 동시 필요) |
| `projects:write` | `fellow_init_project` 신규 프로젝트 자동 등록 |
| `catalog:read` | 플러그인·스킬 카탈로그 조회 (원본 배포는 Git 호스팅 `/builder/sources` 동기화 사용) |

## 3. 멀티 워크스페이스 격리 규칙

여러 워크스페이스(회사 A · 회사 B · 개인)를 함께 쓸 때는 문맥이 섞이지 않게 서버 별칭을 나눕니다. OAuth 2.1 기본 연결에서는 별도 토큰 환경 변수가 필요하지 않습니다.

| 폴더 예시 | 서버 별칭 |
| --- | --- |
| `company-a/` | `fellow-acme` |
| `company-b/` | `fellow-studio` |
| `personal-app/` | `fellow-personal` |

## 4. 전역 MCP 연결 2차 가드 (`project_context`)

프로젝트 로컬 `.mcp.json`을 지원하지 않는 도구에서 전역 MCP로 연결했다면, 프로젝트 파일 동기화 도구(`fellow_project_context`, `fellow_recommend_context`, `fellow_pull_context`, `fellow_check_drift`, `fellow_freeze_context`, `fellow_propose_upstream`) 호출 시 저장소 루트의 `.fellow-project.json`(레거시 `.cowork-project.json`) 또는 `.agents/context.lock.json`에서 읽은 비비밀 `project_context`를 함께 전달합니다.

```json
{
  "project_context": {
    "project": "my-app"
  }
}
```

- 표식 파일이 없는 개인·외부 프로젝트에서는 Fellow 동기화 도구를 호출하지 않습니다.
- 실제 접근 권한은 서버의 OAuth/PAT 프로젝트 범위 및 멤버 권한으로 강제되므로, `.fellow-project.json`에는 비밀 토큰을 넣지 않습니다.
