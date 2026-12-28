import type {
  CatalogItemType,
  CatalogSourceOrigin,
  PluginCapability,
  PluginCategory,
  PluginPermissionMode,
} from "@/shared/api/types";

export const PLUGIN_CATEGORY_META: Record<
  PluginCategory,
  { label: string; description: string }
> = {
  dev: {
    label: "개발 · 코드",
    description: "저장소, 이슈 트래커, 배포 도구를 에이전트와 연결합니다.",
  },
  collab: {
    label: "업무 · 협업",
    description: "문서, 일정, 디자인, 사내 앱을 한곳에서 연동합니다.",
  },
  general: {
    label: "워크스페이스 도구",
    description: "워크스페이스 운영과 반복 업무를 돕는 플러그인입니다.",
  },
};

export const PLUGIN_CATEGORY_ORDER: readonly PluginCategory[] = ["dev", "collab", "general"];

export const PLUGIN_CAPABILITY_LABELS: Record<PluginCapability, string> = {
  ui: "화면 UI",
  mcp: "MCP",
  a2ui: "A2UI",
  skill: "스킬",
};

export const PLUGIN_SOURCE_LABELS: Record<CatalogSourceOrigin, string> = {
  official: "Haekii 공식",
  org: "우리 워크스페이스",
  external: "외부 피드",
};

export const PLUGIN_ITEM_TYPE_LABELS: Record<CatalogItemType, string> = {
  app: "업무 앱",
  skill: "절차 스킬",
  guide: "상시 규칙",
  mcp: "MCP 커넥터",
  bundle: "추천 팩",
};

export const PLUGIN_RUNTIME_LABELS: Record<string, string> = {
  workspace: "워크스페이스",
  assistant: "에이전트",
  universal: "공통",
};

export const PLUGIN_PERMISSION_OPTIONS: ReadonlyArray<{
  value: PluginPermissionMode;
  label: string;
}> = [
  { value: "read_only", label: "읽기 전용" },
  { value: "ask_write", label: "쓰기 시 승인" },
  { value: "auto_allow", label: "자동 허용" },
];

export function formatContextTokens(tokens: number | null | undefined): string | null {
  if (tokens === null || tokens === undefined || tokens <= 0) return null;
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return `컨텍스트 ${Number.isInteger(k) ? k : k.toFixed(1)}k 토큰`;
  }
  return `컨텍스트 ${tokens} 토큰`;
}
