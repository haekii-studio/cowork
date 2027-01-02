# Triage 라벨

이 저장소(`haekii-studio/fellow`)는 `issue-management` 스킬의 기본 트리아지 5역할을 그대로 사용합니다.

## 트리아지 역할 매핑

| 역할 | 이 저장소 라벨 | 뜻 | 판정 기준 |
| --- | --- | --- | --- |
| `needs-triage` | `needs-triage` | 검토 필요 | 아직 처리 방향을 분류하지 않았습니다. |
| `needs-info` | `needs-info` | 추가 정보 필요 | 보고자의 추가 정보나 요구사항 결정이 필요합니다. |
| `ready-for-agent` | `ready-for-agent` | 에이전트 준비 | 범위·수용 조건·의존성이 명확하고 에이전트가 맡을 수 있습니다. |
| `ready-for-human` | `ready-for-human` | 사람 준비 | 사람이 처리해야 하는 결정·권한·현장 작업이 남아 있습니다. |
| `wontfix` | `wontfix` | 처리하지 않음 | 해결하지 않기로 결정했습니다. 사유를 남기고 승인 범위에서 닫습니다. |

### 운용 규칙

- 판정 역할 라벨은 이슈당 동시에 하나만 붙입니다. 역할을 전환할 때 이전 판정 라벨만 제거하고 아래 분류 라벨은 유지합니다.
- `ready-for-agent`는 작업 준비도 판정이며 실행·배포 승인 자체를 대체하지 않습니다.
- 선행 이슈가 남아 있어 아직 착수할 수 없는 후속 로드맵 이슈는 `needs-triage` 또는 `ready-for-human`으로 두고 의존 이슈를 본문에 명시합니다.

## 보조 분류 라벨 (GitHub 기본 라벨 활용)

| 목적 | 라벨 |
| --- | --- |
| 기능 추가 · 개선 | `enhancement` |
| 결함 수정 | `bug` |
| 문서 작업 | `documentation` |
| 접근성 개선 | `accessibility` |
