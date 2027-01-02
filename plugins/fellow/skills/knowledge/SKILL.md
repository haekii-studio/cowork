---
name: knowledge
description: "Fellow 지식베이스에서 팀 제품·인프라·도메인·정책·역할·용어를 조회(ontology_pinned_summary · ontology_search · ontology_get · ontology_impact)하거나, MCP 도구(ontology_create · ontology_propose_change · ontology_supersede)로 신규 생성·변경 제안·교체할 때 사용한다."
---

# Fellow 지식베이스 조회 · 생성 · 제안 (`knowledge`)

팀의 단일 기준값(제품·도메인·계정·보안 키 이름표·정책·역할·용어·인사)을 MCP만으로 정확히 조회·신규 등록·수정·교체하는 스킬입니다.

## 1. 지식베이스 조회 흐름

1. **핵심 목차 먼저**: 작업 시작 시 `ontology_pinned_summary`로 상시 핵심(`pinned`) 항목 지도를 훑습니다. 과거 시점이 필요하면 `as_of`(ISO 8601)를 넘깁니다.
2. **조건 검색**: 세부 사실이 필요하면 `ontology_search`를 호출합니다.
   - 주요 필터: `q`, `namespace`(`infra` | `secret` | `product` | `policy` | `role` | `glossary` | `hr`), `status`, `pinned`, `validity`(`active` | `scheduled` | `expired` | `all`), `as_of`.
   - 기본은 현재 유효 항목만 반환하므로, 과거 이력을 찾을 때만 `include_expired: true` 또는 `validity: "expired"`를 켭니다.
3. **상세 · 영향도 확인**: 특정 항목 변경 전에는 `ontology_get(entity_key)`와 `ontology_impact(entity_key, max_depth)`로 참조 중인 다른 제품·도메인·정책을 확인합니다.

## 2. MCP 쓰기 도구 3종 · 권한 기준

모든 쓰기 요청은 기본값이 **`needs-review`(검토 대기 초안)**입니다. 관리 권한자가 명시적으로 지시했고 토큰에 `ontology:write` 스코프와 사용자 `knowledge.write` 권한이 함께 있을 때만 `direct_apply: true`로 즉시 반영합니다.

| 상황 | 도구 | 기본 동작 | 즉시 반영 조건 |
| --- | --- | --- | --- |
| 새 항목 등록 | `ontology_create` | `needs-review` 초안 생성 | `direct_apply: true` (+ 선택 `status`, `pinned`, `valid_from`, `valid_to`) |
| 기존 항목 수정 · 핵심 고정 | `ontology_propose_change` | `needs-review` 수정 제안 | `direct_apply: true` (+ 선택 `title`, `summary`, `pinned`, `valid_from`, `valid_to`) |
| 기간 마감 + 신규 교체 | `ontology_supersede` | 즉시 교체 (`ontology:write` + `knowledge.write` 필수) | 기존 `valid_to` 마감 + 신규 `valid_from` 연결 |

```text
ontology_create({
  entity_key: "product.my-app",
  domain_group: "products",
  attributes: { name: "My App", repo: "org/my-app", visibility: "private" },
  pinned: false,
  reason: "신규 서비스 등록 제안"
})
```

```text
ontology_propose_change({
  entity_key: "product.my-app",
  attributes_patch: { site: "https://my-app.example.com" },
  reason: "프로덕션 배포 주소 변경 반영"
})
```

## 3. 작업 중 자동 제안 & 저장소 스캔 절차

코딩·배포·설계 작업 중 아래 변경을 발견하거나 사용자가 `"이 저장소 정보로 지식베이스 갱신해 줘"`라고 요청하면 수행합니다.

- 새 제품·서비스·저장소 생성 또는 공개 범위·배포 URL 변경
- 도메인·인프라 제공자·계정 용도 변경
- 보안 키(환경변수) 추가·보관 위치 변경 (**실물 값 절대 금지, 변수명과 금고 위치만**)
- 팀 핵심 정책·역할·용어 정의 변경

1. 저장소의 `README.md`, `AGENTS.md`, `package.json`(배포 설정 파일명만 확인, `.env` 실물 값 읽기·전송 금지)을 읽습니다.
2. `ontology_search`로 기존 항목과 대조합니다.
3. 없는 항목은 `ontology_create`, 바뀐 항목은 `ontology_propose_change`, 이력 보존 교체가 필요한 항목은 `ontology_supersede`로 [entity-templates.md](references/entity-templates.md) 규격에 맞춰 제출합니다.
   - 자동 감지는 `direct_apply` 없이 초안(`needs-review`)으로 제출합니다.
   - 관리 권한자가 직접 반영을 지시한 경우에만 `direct_apply: true`를 사용합니다.
4. 제출한 항목 키·상태(`needs-review` 또는 `verified`)·변경 사유를 표로 짧게 보고합니다.

## 4. 완료 점검

1. `attributes` / `attributes_patch` / `reason`에 실제 API 키·토큰·비밀번호·개인 실명이 0건인가?
2. 식별자(`entity_key`)가 네임스페이스 접두어 규칙(`product.`, `infra.domain.`, `secret.`, `policy.` 등)을 따르는가?
3. 보안 키 항목에는 `env`(변수명)와 `stored_in`(보관 위치)만 적었는가?
4. 자동 감지는 초안(`needs-review`)으로, 명시적 지시만 `direct_apply: true`로 제출했는가?
