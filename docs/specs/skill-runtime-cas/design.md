# 스킬 실행 환경 분리 및 CAS 파일 스토리지 설계

## 1. 데이터베이스 스키마 (`server/drizzle/0006_skill_runtime_and_cas_blobs.sql`)

- `catalog_items`:
  - `runtime TEXT NOT NULL DEFAULT 'universal'` (`CHECK (runtime IN ('workspace', 'assistant', 'universal'))`)
  - 인덱스: `idx_catalog_items_runtime`
  - 백필: `guide`·`bundle` 및 개발자 스킬(`audience = 'dev'` 등) → `'workspace'`
- `catalog_skill_files`:
  - `blob_sha256 TEXT` (64자리 SHA-256 hex, CAS 파일 키)
  - `mime_type TEXT NOT NULL DEFAULT 'text/markdown; charset=utf-8'`
  - `size_bytes INTEGER NOT NULL DEFAULT 0`
  - `is_binary BOOLEAN NOT NULL DEFAULT false`
  - `executable BOOLEAN NOT NULL DEFAULT false`

## 2. 백엔드 모듈 구조 (`server/src/modules/catalog/`)

- **Domain**:
  - `domain/storage/artifact-blob-storage.port.ts`: `ARTIFACT_BLOB_STORAGE_TOKEN`, `ArtifactBlobStoragePort` (`putBlob`, `getBlob`, `hasBlob`)
  - `domain/delivery/context-delivery.policy.ts`:
    - `normalizeAndValidateRelPath(rawPath)` (상위 경로 `..`, 절대경로, `.git/`, `SKILL.md` 차단)
    - `isRuntimeCompatibleWith(itemRuntime, target)` (`workspace` / `assistant`)
    - `computeAggregateContentHash(contentBody, files)` (매니페스트 SHA-256 기반 결정론적 해시)
    - `ContextRevisionFile`에 `blobSha256`, `mimeType`, `sizeBytes`, `isBinary`, `executable` 필드 확장
  - `domain/item/catalog-item.ts`: `readonly runtime: CatalogRuntime` 추가
- **Infrastructure**:
  - `infrastructure/local-cas-blob.storage.ts`: `LocalCasBlobStorage` (`<FELLOW_BLOB_DIR>/sha256/aa/bb/<sha256>`, 임시파일 후 rename 원자적 쓰기, SHA-256 정규식 검증)
- **Application**:
  - `CatalogItemService` & `ContextDeliveryService` & `FeedSourceService`:
    - 첨부 파일 저장 시 `ArtifactBlobStoragePort.putBlob()`으로 CAS 저장 후 DB에는 매니페스트·메타만 저장
    - 파일 조회(`getSkillFile`, `getSkillFileRaw`, `pullContext`) 시 `blobSha256` 우선 로드 + 레거시 `content` 폴백
    - `GET /api/v1/catalog/skills/:slug/file/raw?path=...` 원본 바이트 스트리밍 추가
  - `AssistantService.equipItem`: `itemType === "skill"` && `detail.runtime === "workspace"`일 때 `EQUIPMENT_UNSUPPORTED` 예외 발생
- **환경 변수 (`server/src/shared/config/env.ts`, `deploy/docker-compose.yml`)**:
  - `FELLOW_BLOB_DIR` 기본 `./.fellow-blobs` (기존 `./.cowork-blobs` · `./.den-blobs` 자동 폴백), Docker 컨테이너 `/app/data/blobs`
  - Fastify `bodyLimit`: `24 * 1024 * 1024` (다중 파일·바이너리 폴더 업로드 수용)

## 3. 프론트엔드 UI (`web/src/`)

- `shared/ui/status-badge.tsx`: `RuntimeBadge` (`코딩 에이전트` / `AI 비서` / `공통`)
- `features/catalog/skill-folder-picker.tsx`: 폴더 통째로 선택(`webkitdirectory`) + 개별 파일 추가 + `SKILL.md` 자동 추출 + 텍스트/바이너리 자동 인코딩 재사용 컴포넌트
- `pages/_app/catalog/index.tsx`: `runtime` 필터 Select + 카드 `RuntimeBadge` + 등록 모달에 `runtime` 선택 및 `SkillFolderPicker`
- `pages/_app/catalog/$itemType.$slug.tsx`: `RuntimeBadge` + 파일별 크기/타입/실행권한 배지 + 이미지 미리보기/원본 다운로드 + `새 버전 발행` 모달에 `runtime` 변경 및 다중 파일·폴더 업로드
- `features/assistant/assistant-context-panel.tsx`: `compatibleWith: "assistant"` 필터로 호환 스킬만 표시
