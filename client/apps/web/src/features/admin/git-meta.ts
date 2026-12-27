import type { GitConnectionRepoView, GitProvider } from "@/shared/api/types";

/** Git 호스팅 제공자별 UI 메타데이터입니다. */
export const GIT_PROVIDER_META: Record<
  GitProvider,
  {
    label: string;
    short: string;
    defaultBaseUrl: string;
    urlPlaceholder: string;
    tokenGuide: string;
    desc: string;
  }
> = {
  github: {
    label: "GitHub",
    short: "GH",
    defaultBaseUrl: "https://api.github.com",
    urlPlaceholder: "https://api.github.com 또는 https://github.company.com/api/v3",
    tokenGuide: "Fine-grained PAT(Contents Read) 또는 GitHub App 설치 토큰",
    desc: "클라우드 · Enterprise Server (PAT · App)",
  },
  gitlab: {
    label: "GitLab",
    short: "GL",
    defaultBaseUrl: "https://gitlab.com",
    urlPlaceholder: "https://gitlab.com 또는 https://gitlab.company.internal",
    tokenGuide: "Project/Group/Personal Token (read_api, read_repository)",
    desc: "클라우드 · 사내 셀프호스트",
  },
  gitea: {
    label: "Gitea",
    short: "GT",
    defaultBaseUrl: "",
    urlPlaceholder: "https://git.company.com",
    tokenGuide: "Access Token (read:repository, read:user)",
    desc: "사내 경량 셀프호스트 Git",
  },
};

export const GIT_WIZARD_STEPS = [
  { id: "auth", label: "호스팅 · 인증 검증" },
  { id: "repos", label: "저장소 선택 · 웹훅" },
] as const;

export const GIT_SYNC_STATUS_LABELS: Record<GitConnectionRepoView["lastSyncStatus"], string> = {
  idle: "대기",
  syncing: "동기화 중",
  success: "동기화됨",
  failed: "실패",
};
