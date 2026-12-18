# ADR-0005: 스킬 실행 환경(runtime) 분리 및 Den 자체 CAS 파일 스토리지 전환

- **상태**: 채택됨 (Accepted)
- **날짜**: 2026-12-18
- **관련 이슈**: #9
- **선행 ADR**: `0004-managed-context-delivery.md`

## 1. 배경

조직 구성원은 Git 호스팅(GitHub·GitLab·Gitea)을 사용하는 개발자와 Git 호스팅을 전혀 쓰지 않는 비개발자 직원(기획·운영·디자인·경영지원)으로 나뉩니다.

1. **실행 환경 불일치 문제**: Claude Code·Codex·Antigravity·Cursor 같은 로컬 코딩 에이전트용 스킬(`backend-engineering`, `lean-sdlc` 등)은 로컬 파일시스템·터미널·Git 도구를 전제로 합니다. 이를 웹 브라우저 기반 Den 개인 비서에 연결해도 실행할 수 없습니다. 반대로 비개발자용 웹 개인 비서 스킬은 프로젝트 Git 저장소에 설치할 대상이 아닙니다.
2. **DB 텍스트 전용 보관의 한계**: `catalog_skill_files.content`와 `catalog_item_revisions.files_json`에 모든 파일 본문을 PostgreSQL 텍스트·JSONB로 복사해 보관하면, 다중 폴더 스킬의 버전이 쌓일수록 DB가 비대해지고 이미지·문서 양식(`.docx`, `.xlsx`, `.hwpx`, `.pdf`)·실행권한(`+x`) 스크립트를 안전하게 보관할 수 없습니다.
3. **Git 호스팅 중립성**: 조직마다 GitHub·GitLab·Gitea가 다르고 비개발자는 Git 계정이 없으므로, 스킬 원본 보관의 기본값은 특정 Git 호스팅이 아니라 Den 자체 레지스트리여야 하며, 외부 Git 동기화(`feed_sources`)는 선택 옵션으로 두어야 합니다.

## 2. 결정

### 2.1 실행 환경(`catalog_items.runtime`) 3분류

모든 카탈로그 항목에 `runtime` 속성을 도입합니다 (`workspace` | `assistant` | `universal`).

| 값 | 대상 | 소비 경로 | 제약 |
| --- | --- | --- | --- |
| `workspace` | 로컬 코딩 에이전트(Claude Code·Codex·Antigravity·Cursor) | 프로젝트 Git(`.agents/skills/`, `docs/guides/`)에 `den_pull_context`로 설치 | 웹 개인 비서 장착 차단 및 목록 비노출 |
| `assistant` | Den 웹 개인 비서(비개발자 포함 전 직원) | Den 코어 도구 + 승인 원격 MCP + 프롬프트로 웹 비서에서 활성화 | 프로젝트 온보딩(`den_recommend_context` / `den_pull_context`) 제외 |
| `universal` | 공통(순수 지식·문서 작성·분석 지침) | 웹 개인 비서 및 코딩 에이전트 모두 사용 가능 | 양쪽 모두 허용 |

기본값 규칙: `guide`와 `bundle`은 생성 시 미지정이면 `workspace`, `skill`과 `mcp`는 `universal`을 기본으로 합니다.

### 2.2 하이브리드 CAS 파일 스토리지 + DB 매니페스트

npm·Docker Registry·Git `.git/objects`와 동일한 내용 주소 지정 저장소(Content-Addressable Storage, CAS)를 도입합니다.

- **PostgreSQL (메타·검색·매니페스트)**:
  - `catalog_items.content_body`: `SKILL.md` 또는 가이드 본문(검색·임베딩·점진적 공개 진입점)
  - `catalog_skill_files`: `rel_path`, `blob_sha256`, `content_hash`, `mime_type`, `size_bytes`, `is_binary`, `executable`, `line_count` 메타데이터(신규 저장 시 DB `content` 컬럼은 비워 중복 제거, 기존 레거시 행은 `blob_sha256 IS NULL`일 때 `content` 컬럼으로 무중단 폴백)
  - `catalog_item_revisions.files_json`: 버전별 파일 목록 **매니페스트**(`relPath`, `contentHash`, `blobSha256`, `mimeType`, `sizeBytes`, `isBinary`, `executable`)만 저장하여 리비전 누적 시 DB 비대화를 방지
- **로컬 CAS 스토리지 (`DEN_BLOB_DIR`, Docker 기본 `/app/data/blobs`)**:
  - `ArtifactBlobStoragePort` 도메인 포트 + `LocalCasBlobStorage` 인프라 구현체로 추상화(추후 S3 어댑터 교체 가능)
  - 저장 경로: `<DEN_BLOB_DIR>/sha256/<앞2자리>/<다음2자리>/<64자리SHA256>`
  - 동일 내용의 파일은 버전이 올라가도 1회만 저장(자동 중복 제거)
- **안전장치**:
  - `relPath` 정규화 시 상위 경로 탈출(`..`), 절대 경로, null 바이트, `.git/` 경로, 첨부 파일 내 `SKILL.md` 중복을 도메인 규칙으로 차단
  - 텍스트 파일은 기존대로 시크릿 스캔 적용, 바이너리 파일은 단일 파일 최대 10MB·항목당 최대 200파일 제한
  - 집계 해시(`computeAggregateContentHash`)는 `SKILL.md` 해시 + 정렬된 파일별 `(relPath, contentHash, executable)` 매니페스트 기반으로 계산하여 바이너리·실행권한 변경까지 결정론적으로 감지

### 2.3 Git 호스팅과의 관계

- **기본값**: Den 웹 UI(폴더·다중 파일 업로드), REST API, Remote MCP(`den_propose_upstream`)로 Den 자체 CAS 레지스트리에 직접 저장·버전 발행합니다.
- **선택 옵션**: 기존 GitHub·GitLab·Gitea 저장소 연동(`feed_sources`)은 외부/사내 Git에서 스킬을 가져와 Den CAS 스토리지에 스냅샷으로 적재하는 단방향 Import 경로로 유지합니다.

## 3. 결과 및 영향

- **장점**: 개발자와 비개발자 스킬 경계가 명확해지고, 웹 UI에서 다중 폴더·이미지·문서 양식 스킬을 Git 없이 바로 관리할 수 있습니다. 2컨테이너(`den-app` + `postgres`) 셀프호스팅 구성은 그대로 유지됩니다(`/app/data` 볼륨 재활용).
- **주의사항**: 집계 해시 계산이 텍스트 인라인 방식에서 매니페스트 해시 방식으로 확장되므로, 업그레이드 후 기존 `den` 저장소의 `.agents/context.lock.json`을 `den_pull_context`로 1회 재동기화합니다.
