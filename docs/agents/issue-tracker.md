# 이슈 트래커: GitHub

이 저장소(`haekii-studio/cowork`)의 이슈는 GitHub Issues에서 관리합니다. 모든 이슈 작업은 `gh` CLI로 수행하며, 대상 저장소를 명시할 때는 `-R haekii-studio/cowork`을 사용합니다.

## 사용법

- **이슈 만들기**: `gh issue create -R haekii-studio/cowork --title "..." --body "..." --label "..."` (긴 본문은 `--body-file <경로>`)
- **이슈 읽기**: `gh issue view <번호> -R haekii-studio/cowork --json number,title,body,labels,comments`
- **이슈 목록**: `gh issue list -R haekii-studio/cowork --state open --json number,title,labels` (`--state closed`, `--label` 필터도 사용)
- **댓글 달기**: `gh issue comment <번호> -R haekii-studio/cowork --body "..."`
- **라벨 변경**: `gh issue edit <번호> -R haekii-studio/cowork --add-label "..." --remove-label "..."`
- **이슈 닫기**: `gh issue comment <번호> -R haekii-studio/cowork --body "..."` 후 `gh issue close <번호> -R haekii-studio/cowork` (PR 머지 시 본문에 `Closes #<번호>`를 적어 자동 종료)
- **라벨 초기 설정(승인 시)**: `gh label list -R haekii-studio/cowork --limit 1000`으로 기존 라벨을 확인하고, 누락 라벨만 `gh label create <이름> -R haekii-studio/cowork --color <6자리 HEX> --description "..."`로 생성합니다. 기존 라벨 덮어쓰기 옵션(`--force`)은 사용하지 않습니다.

첫 이슈 생성 전 `gh repo view --json nameWithOwner`로 대상 저장소가 `haekii-studio/cowork`인지 확인합니다.

## 검증 증거 첨부

- UI·화면 변경이 있는 이슈는 실제 실행 화면을 확인한 결과를 댓글에 기록합니다.
- 현재 Private 저장소이지만 추후 Public 전환 예정이므로, 이슈 본문·댓글·첨부 이미지에 사내 기밀, 실제 API 키·토큰·비밀번호, 개인 실명, 로컬 사용자 경로가 포함되지 않도록 합성·비식별 데이터만 사용합니다.
- 외부 이미지 호스팅으로 임의 전환하지 않으며, CLI에서 직접 첨부할 수 없는 경우 검증 환경·실행 결과와 로컬 확인 범위를 댓글에 명시합니다.

## PR을 요청 창구로 보기

**PR을 요청 창구로 봄: no.**
