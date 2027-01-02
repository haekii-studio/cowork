import { queryOptions } from "@tanstack/react-query";
import { apiRequest } from "./http";
import type {
  CatalogItemType,
  CatalogProposalStatus,
  PublicBrandingView,
  UserView,
} from "./types";

/** Fellow 웹 · 데스크톱 공용 TanStack Query 캐시 키 모음입니다. */
export const fellowQueryKeys = {
  me: ["auth", "me"] as const,
  myPreferences: ["auth", "me", "preferences"] as const,
  mySessions: ["auth", "sessions"] as const,
  branding: ["workspace", "branding"] as const,
  users: ["auth", "users"] as const,
  memberDetail: (userId: string) => ["auth", "users", userId] as const,
  myAiUsage: ["auth", "me", "ai-usage"] as const,
  roles: ["roles"] as const,
  permissionCatalog: ["roles", "permissions"] as const,
  teams: ["teams"] as const,
  ontologyStats: ["ontology", "stats"] as const,
  ontologyList: (params: Record<string, unknown>) => ["ontology", "entities", params] as const,
  ontologyDetail: (entityKey: string) => ["ontology", "entity", entityKey] as const,
  ontologyRevisions: (entityKey: string) => ["ontology", "revisions", entityKey] as const,
  ontologyImpact: (entityKey: string) => ["ontology", "impact", entityKey] as const,
  catalogList: (params: Record<string, unknown>) => ["catalog", "items", params] as const,
  catalogDetail: (type: CatalogItemType, slug: string) => ["catalog", "item", type, slug] as const,
  catalogRevisions: (type: CatalogItemType, slug: string) =>
    ["catalog", "revisions", type, slug] as const,
  catalogSkillFile: (slug: string, path: string) => ["catalog", "skill-file", slug, path] as const,
  catalogProposals: (status?: CatalogProposalStatus) =>
    ["catalog", "proposals", status ?? "all"] as const,
  catalogProposalDetail: (proposalId: string) => ["catalog", "proposal", proposalId] as const,
  feedSources: ["catalog", "feed-sources"] as const,
  projects: ["projects"] as const,
  projectBindings: (projectId: string) => ["projects", projectId, "bindings"] as const,
  projectSnippets: (slug: string) => ["projects", slug, "snippets"] as const,
  tokens: ["tokens"] as const,
  mcpAuditLogs: (params: Record<string, unknown>) => ["mcp", "audit-logs", params] as const,
  feedRoot: ["feed", "posts"] as const,
  feedPosts: (params: Record<string, unknown>) => ["feed", "posts", params] as const,
  llmProviders: ["admin", "llm-providers"] as const,
  llmProviderModels: (id: string) => ["admin", "llm-providers", id, "models"] as const,
  assistantBots: ["assistant", "bots"] as const,
  assistantBot: (botId: string) => ["assistant", "bot", botId] as const,
  assistantBotMemories: (botId: string) => ["assistant", "bot", botId, "memories"] as const,
  assistantBotStats: (botId: string) => ["assistant", "bot", botId, "stats"] as const,
  assistantBotContextBudget: (botId: string) =>
    ["assistant", "bot", botId, "context-budget"] as const,
  assistantProfile: ["assistant", "profile"] as const,
  assistantMemories: ["assistant", "memories"] as const,
  assistantThreads: ["assistant", "threads"] as const,
  assistantThreadsByBot: (botId?: string) => ["assistant", "threads", botId ?? "all"] as const,
  assistantThread: (threadId: string) => ["assistant", "thread", threadId] as const,
  apps: ["apps"] as const,
  appFavorites: ["apps", "favorites"] as const,
  appDetail: (slug: string) => ["apps", slug] as const,
  pluginsRoot: ["plugins"] as const,
  plugins: (params: Record<string, unknown> = {}) => ["plugins", "list", params] as const,
  pluginDetail: (slug: string, itemType?: CatalogItemType) =>
    ["plugins", "detail", slug, itemType ?? "auto"] as const,
  pluginAgents: (slug: string, itemType?: CatalogItemType) =>
    ["plugins", "agents", slug, itemType ?? "auto"] as const,
  pluginSkillFiles: (slug: string, itemType?: CatalogItemType) =>
    ["plugins", "skill-files", slug, itemType ?? "auto"] as const,
  pluginSkillFile: (slug: string, path: string, itemType?: CatalogItemType) =>
    ["plugins", "skill-file", slug, itemType ?? "auto", path] as const,
  pluginSkillDetail: (slug: string, skillSlug: string, itemType?: CatalogItemType) =>
    ["plugins", "skill-detail", slug, skillSlug, itemType ?? "auto"] as const,
  pluginSkillEntryFile: (
    slug: string,
    skillSlug: string,
    path: string,
    itemType?: CatalogItemType,
  ) => ["plugins", "skill-entry-file", slug, skillSlug, itemType ?? "auto", path] as const,
  builderTools: (slug: string, itemType?: CatalogItemType | "core") =>
    ["builder", "tools", slug, itemType ?? "auto"] as const,
  builderSources: ["builder", "sources"] as const,
  adminNavApps: ["admin", "apps"] as const,
  oauthGrants: ["oauth", "grants"] as const,
  notificationsListRoot: ["notifications", "list"] as const,
  notifications: (unreadOnly = false, limit = 80) =>
    ["notifications", "list", unreadOnly ? "unread" : "all", limit] as const,
  pushConfig: ["notifications", "push", "config"] as const,
  pushSubscriptions: ["notifications", "push", "subscriptions"] as const,
  messagingDirectory: ["messaging", "directory"] as const,
  messagingRooms: ["messaging", "rooms"] as const,
  messagingRoom: (roomId: string) => ["messaging", "room", roomId] as const,
  messagingMessages: (roomId: string) => ["messaging", "messages", roomId] as const,
  messagingAttachments: (roomId: string) => ["messaging", "attachments", roomId] as const,
  messagingSchedules: (roomId: string) => ["messaging", "schedules", roomId] as const,
  messagingRoomMemories: (roomId: string) => ["messaging", "memories", roomId] as const,
  messagingBookmarks: ["messaging", "bookmarks"] as const,
  adminMessagingPolicy: ["admin", "messaging", "policy"] as const,
  invitations: ["admin", "invitations"] as const,
  groups: ["groups"] as const,
  smtpSettings: ["admin", "smtp"] as const,
  storageSettings: ["admin", "storage"] as const,
  securityAuditLogs: (params: Record<string, unknown>) => ["admin", "audit-logs", params] as const,
  calendars: ["calendar", "calendars"] as const,
  calendarEvents: (params: Record<string, unknown>) => ["calendar", "events", params] as const,
};

export const meQueryOptions = () =>
  queryOptions({
    queryKey: fellowQueryKeys.me,
    queryFn: () => apiRequest<UserView>("/api/v1/auth/me"),
    staleTime: 30_000,
    retry: false,
  });

export const DEFAULT_BRANDING: PublicBrandingView = {
  hostId: undefined,
  serverVersion: undefined,
  name: "Fellow",
  tagline: "팀의 대화와 사내 앱이 모이는 공간",
  themeColor: "#14161B",
  hasCustomLogo: false,
  logoVersion: 0,
  logoUrl: "/brand/default-logo.svg",
  faviconUrl: "/brand/default-favicon.svg",
  appleTouchIconUrl: "/brand/default-apple-touch-icon.png",
  icon192Url: "/brand/default-icon-192.png",
  icon512Url: "/brand/default-icon-512.png",
  updatedAt: "",
};

export const brandingQueryOptions = () =>
  queryOptions({
    queryKey: fellowQueryKeys.branding,
    queryFn: () => apiRequest<PublicBrandingView>("/api/v1/branding"),
    staleTime: 60_000,
    retry: 1,
  });
