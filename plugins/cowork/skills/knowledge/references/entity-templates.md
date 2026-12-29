# 지식베이스 도메인별 식별자 · 속성 템플릿

Cowork 지식베이스의 8개 도메인 유형과 권장 식별자(`entity_key`) 규칙입니다.

| 도메인 유형 | `namespace` | `entity_key` 접두어 | 핵심 속성 예시 |
| --- | --- | --- | --- |
| 제품 | `product` | `product.<slug>` | `name`, `repo`, `visibility`, `site`, `owner`, `policies`, `note` |
| 도메인 | `infra` | `infra.domain.<slug>` | `domain`, `provider`, `subdomain_rule` |
| 계정 | `infra` | `infra.account.<slug>` | `org`, `email`, `url`, `purpose` |
| 보안 키(이름표) | `secret` | `secret.<service>.<name>` | `env`, `stored_in`, `scope`, `note` |
| 정책 | `policy` | `policy.<slug>` | `title`, `scope`, `rule` |
| 역할 | `role` | `role.<slug>` | `name`, `email_ref`, `approves` |
| 용어 | `glossary` | `glossary.<slug>` | `term`, `meaning` |
| 인사 | `hr` | `hr.<slug>` | `title`, `note` |

## 작성 원칙

- **시크릿 이름표 원칙**: `secret.*`에는 실제 키·토큰·비밀번호를 절대 넣지 않습니다. 환경변수 이름(`env`)과 보관 위치(`stored_in`: 예 `"GitHub Actions Secret"`, `"Password Manager"`)만 기록합니다.
- **참조 연결**: 다른 항목을 가리킬 때는 자유 텍스트 대신 `entity_key`(예: `owner: "role.founder"`, `policies: ["policy.secrets-never-in-git"]`)를 사용해 `ontology_impact` 추적이 동작하게 합니다.
- **핵심(`pinned`) 지정 기준**: 모든 작업에서 매번 알아야 하는 소수 핵심 항목(주요 제품·도메인·절대 정책)만 핵심으로 권장합니다. 세부 운영 정보는 일반 검색용으로 둡니다.
- **기간 관리**: 날짜가 바뀔 정책이나 임시 프로젝트는 기존 항목을 덮어쓰지 않고 웹 화면의 `교체(supersede)`나 `validFrom`/`validTo`로 과거 기록을 보존합니다.
