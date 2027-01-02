import { assistantApi, llmProvidersApi } from "./ai-api";
import { calendarApi } from "./calendar-api";
import {
  authApi,
  brandingApi,
  groupsApi,
  invitationsApi,
  mediaApi,
  oauthApi,
  rolesApi,
  teamsApi,
} from "./auth-api";
import { catalogApi, feedApi, ontologyApi } from "./knowledge-api";
import { adminMessagingApi, messagingApi } from "./messaging-api";
import {
  appsApi,
  builderApi,
  mcpApi,
  notificationsApi,
  pluginsApi,
  projectsApi,
  securityAuditApi,
  smtpApi,
  storageApi,
  tokensApi,
} from "./platform-api";

export {
  brandingQueryOptions,
  fellowQueryKeys,
  DEFAULT_BRANDING,
  meQueryOptions,
} from "./query-keys";

/** 도메인별로 분할된 API 모듈을 통합 공개하는 진입점입니다. */
export const fellowApi = {
  branding: brandingApi,
  auth: authApi,
  invitations: invitationsApi,
  roles: rolesApi,
  teams: teamsApi,
  groups: groupsApi,
  oauth: oauthApi,
  media: mediaApi,
  apps: appsApi,
  plugins: pluginsApi,
  builder: builderApi,
  notifications: notificationsApi,
  smtp: smtpApi,
  storage: storageApi,
  securityAudit: securityAuditApi,
  ontology: ontologyApi,
  catalog: catalogApi,
  projects: projectsApi,
  tokens: tokensApi,
  mcp: mcpApi,
  feed: feedApi,
  llmProviders: llmProvidersApi,
  assistant: assistantApi,
  messaging: messagingApi,
  adminMessaging: adminMessagingApi,
  calendar: calendarApi,
};
