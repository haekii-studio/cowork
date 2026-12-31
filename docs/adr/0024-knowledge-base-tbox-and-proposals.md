# ADR-0024: 지식베이스 동적 TBox 스키마, 원본 비파괴 변경 제안, 출처 추적

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-31
- **번호 참고**: 작업 시점 워크트리에 `ADR-0023`(비비밀 프로젝트 폴더 표식 전환)이 선점되어 있어 본 결정은 `ADR-0024` / 마이그레이션 `0032`로 채번합니다.
- **선행 ADR**:
  - [ADR-0001](0001-architecture-baseline.md)
  - [ADR-0002](0002-phase1-core-design.md)
  - [ADR-0011](0011-domain-level-rbac-and-mobile-forms.md)
  - [ADR-0016](0016-builder-workflow-and-knowledge-boundary.md)

## 1. 배경

기존 레이어 1 온톨로지는 다음과 같은 구조적 한계가 있었다.

1. **하드코딩된 스키마**: 허용 유형(`domainGroup` 8종)과 관계 추출 규칙이 코드·DB CHECK 제약에 고정되어 `hosts`·`services`·`vendors` 같은 신규 유형과 1급 관계를 운영 중에 확장하기 어려웠다.
2. **원본 덮어쓰기 기반 제안 흐름**: `proposeChange(directApply=false)`가 기존 `verified` 엔티티를 직접 수정하고 `needs-review`로 강등해, 검증된 지식과 매 턴 상시 주입(`pinned`) 컨텍스트가 미승인 초안에 오염될 위험이 있었다.
3. **출처·작성자 추적 부재**: 누가 어떤 경로(`web` / `mcp` / `assistant` / `system`)로 항목을 생성·수정·승인했는지 UI와 API에서 일관되게 확인하기 어려웠다.
4. **이중 용어·레거시 YAML 경로 잔존**: `/ontology`와 `/knowledge`가 혼용되고, Git-first 초기 시드용 `syncFromGitYaml` / `import-hq-yaml.ts`가 남아 운영 기준이 분산됐다.

## 2. 결정

### 2.1 확정 용어 및 화면 정보 구조
- 공식 메뉴·페이지 명칭은 **`지식베이스`**(`/knowledge`)로 통일한다. (‘건강 검진’ 같은 비유 용어는 사용하지 않는다.)
- `/knowledge` 상위 탭 4종: **`항목`** · **`변경 제안`** · **`점검`** · **`유형 · 규칙`**
- 항목 상세 다이얼로그 내부 탭 3종: **`정보`** · **`영향도`** · **`이력`**

### 2.2 동적 TBox 스키마 (`kb_entity_types`, `kb_relation_types`, `kb_constraints`)
- `kb_entity_types`: 코어 유형 10종(`hosts`, `services`, `products`, `domains`, `accounts`, `secrets`, `policies`, `roles`, `glossary`, `hr`)과 비코어 기본 예시 1종(`vendors`)을 시드한다.
- `kb_relation_types`: 1급 의미 관계 10종(`authenticates_with`, `hosted_on`, `exposes_domain`, `owned_by`, `approved_by`, `governed_by_policy`, `depends_on`, `hosting_dns`, `email_ref`, `references`)과 정/역방향 한글 라벨을 관리한다.
- `attributes.relations` 배열(`Array<{ relationType, toEntityKey }>`)을 1급 관계 입력 규약으로 공식 지원하고, 기존 암묵 필드(`hosting.dns`, `owner`, `policies`, `email_ref`, `refs`, `services.*`) 추출과 병행한다.
- `kb_constraints`: 필수 관계(`required_relation`), 필수 필드(`required_field`), 고아 보안 키 권고(`orphan_warning`), 만료 임박(`expiring_soon`), 시크릿 실물 차단(`no_raw_secret`) 규칙을 저장한다.
- **절대 불변식**: `secrets` 금지 필드 5종(`value`, `secretValue`, `plainValue`, `rawToken`, `password`)과 `scanSecretsInValue()` 검사는 `is_locked=true` 코어 규칙으로서 커스텀 설정·비활성화 요청과 무관하게 항상 강제한다.
- 기존 `ontology_entities.embedding vector(1536)` 컬럼은 향후 하이브리드 검색 연동을 위해 그대로 보존한다.

### 2.3 원본 비파괴 변경 제안 큐 (`kb_proposals`)
- `proposeChange(directApply !== true)`는 기존 `ontology_entities` 행을 수정하거나 `needs-review`로 강등하지 않는다. 대신 `kb_proposals` 테이블에 `pending` 초안을 저장한다.
- `knowledge.write` 권한자는 제안 큐에서 전/후 Diff를 검토한 뒤 **`승인하여 반영`**(`mode: "apply"`), **`무중단 교체(-1ms)`**(`mode: "supersede"`), **`반려`** 중 하나를 수행한다.
- 승인 시에만 원본 `ontology_entities`에 반영되고 리비전 이력에 변경자(`actorId`)·승인자(`approvedBy`)·입력 경로(`sourceChannel`)가 기록된다.

### 2.4 출처 추적 (Provenance)
- `ontology_entities`와 `ontology_revisions`에 `source_channel` 컬럼(`'web' | 'mcp' | 'assistant' | 'system'`, 기본 `'web'`)을 추가한다.
- 조회 계층에서 `users` 테이블을 LEFT JOIN해 `createdBy`, `updatedBy`, `actor`, `approver`를 `KnowledgeActorSummary`로 반환한다.

### 2.5 점검 · 영향도 · 상시 요약 지도 고도화
- `GET /api/v1/ontology/review-candidates`는 기존 중복·상충·만료 임박에 더해 활성 TBox 규칙 기반 `constraintViolations`(`missing_required_relation`, `missing_required_field`, `orphan_secret`)를 반환하고 `totalCount`에 합산한다.
- `GET /api/v1/ontology/entities/:entityKey/impact`의 `ImpactNode`에 `relationLabel`(한글 관계 라벨)을 포함한다.
- `getPinnedSummary()` 마크다운 상단에 `[TBox]` 허용 유형·관계 2줄 헤더를 포함한다(핵심 항목 20건 상한 유지).

### 2.6 레거시 YAML 임포트 경로 제거
- `syncFromGitYaml`, `yaml-seed.parser.ts`, `POST /api/v1/ontology/import/yaml`, `server/src/scripts/import-hq-yaml.ts`, `server/package.json`의 `import:hq` 스크립트를 제거한다.

## 3. 기각한 대안

- **코드 Enum 유지 + 속성 자유 필드만 허용**: 신규 유형마다 프론트·백엔드·마이그레이션을 함께 배포해야 하므로 조직 운영 확장에 부적합하다.
- **기존 `needs-review` 직접 덮어쓰기 유지**: 승인 전 초안이 `verified` 지식과 `pinned` 상시 요약 지도에 영향을 주어 신뢰성을 훼손한다.
- **`kb_constraints` 전체 자유 비활성화 허용**: 보안 키 실물 유출 차단 불변식이 실수로 해제될 위험이 있으므로 `is_locked=true` 코어 규칙은 코드와 DB 양측에서 잠근다.
