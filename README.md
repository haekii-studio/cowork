# Den

오픈소스 셀프호스트 **AI 회사 본부 · 온톨로지 허브 · 에이전트 마켓스토어 · Remote MCP 플랫폼**입니다.  
누구나 `docker compose up`으로 자체 서버에 배포해 조직의 온톨로지(레이어 1), 에이전트 스킬·MCP 마켓스토어(레이어 2), Remote MCP(`/mcp`)와 웹/PWA 비서(레이어 3)를 운영할 수 있게 설계합니다.

> 현재는 초기 골격 구축 단계로 비공개(Private) 저장소에서 개발하며, 제품 형태가 갖춰지면 오픈소스(Public)로 전환할 예정입니다. 모든 커밋에 사내 민감 정보·실제 키·토큰을 남기지 않습니다.

## 저장소 구조 (계획)

| 경로 | 역할 | 스택 |
| --- | --- | --- |
| `web/` | 웹 · PWA 클라이언트 | React 19 · Vite PWA · TypeScript · `@haekii-studio/ui-react` |
| `server/` | API · 온톨로지 · 마켓스토어 · Remote MCP · 에이전트 런타임 | NestJS · Node.js 24 · Drizzle ORM · PostgreSQL 17 (`pgvector`) |
| `deploy/` | 셀프호스팅 Docker Compose 및 배포 템플릿 | Docker Compose (`den-app` + `postgres`) |
| `docs/adr/` | 아키텍처 · 제품 결정 기록 | ADR 마크다운 |
| `.agents/skills/` | 프로젝트 로컬 에이전트 스킬 (`haekii-ui` 등) | Agent Skills 표준 (`SKILL.md`) |

## 단계별 로드맵

1. **Phase 1 (v0.1 — 코어 허브)**: 온톨로지 DB(YAML 시드 임포트 포함) · 마켓스토어 UI(공개 피드 동기화 + 비공개 항목 관리) · Remote MCP(`/mcp`, 프로젝트 격리 2중 가드)
2. **Phase 2 (v0.2 — 개인 비서 PWA)**: 웹/PWA 1:1 개인 비서 채팅 · 장기 기억 · 스킬/외부 MCP 장착 · 쓰기 작업 승인 카드
3. **Phase 3 (v0.3 — 팀 협업 & 확장)**: 팀 채팅방(WebSocket) · `@hq` 공용 에이전트 · MCP OAuth 2.1 · 선택 외부 런타임(Pi · Hermes Agent 워커 어댑터)

자세한 아키텍처 결정은 [docs/adr/0001-architecture-baseline.md](docs/adr/0001-architecture-baseline.md)를 참고하세요.
