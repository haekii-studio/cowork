# 검증 체크리스트 (`verify`)

커밋 전에 아래 기계 가드와 점검 항목을 통과합니다.

- 커밋된 ADR 파일(`docs/adr/NNNN-*.md`)에 수정·삭제가 없어야 합니다.
- 변경 파일에 개인 토큰(`fellow_pat_`, `ghp_`, `sk-`, `AKIA`, Private Key 등)이 포함되지 않아야 합니다.
- 변경 범위(`server/**`, `client/**`, `cli/**`)에 맞는 타입체크·린트·테스트를 실행합니다.
- `fellow verify`가 통과해 최종 상태(`verified`)에 도달해야 `pre-commit` 훅이 열립니다.
