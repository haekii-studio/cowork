# ADR 불변 규칙 (`adr-rules`)

아키텍처 결정기록(ADR)은 결정 시점의 불변 역사 기록입니다.

- 이미 커밋된 `docs/adr/NNNN-*.md` 파일은 수정·삭제·이름 변경하지 않습니다.
- 결정을 바꿔야 하면 새 번호(`docs/adr/NNNN-<slug>.md`)로 대체 ADR을 새로 추가합니다.
- `adr-immutable` 가드가 실패하면 변경한 기존 ADR을 `git restore <file>`로 되돌린 뒤 새 ADR로 작성하세요.
