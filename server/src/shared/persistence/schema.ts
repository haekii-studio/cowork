import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { generatePublicId } from "../domain/public-id";

// ============================================================================
// 1. identity 컨텍스트 테이블
// ============================================================================

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    publicId: text("public_id").notNull().unique().$defaultFn(() => generatePublicId()),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    title: text("title").notNull().default(""),
    phone: text("phone").notNull().default(""),
    birthDate: text("birth_date").notNull().default(""),
    note: text("note").notNull().default(""),
    avatarMember: text("avatar_member"),
    avatarStyle: text("avatar_style").notNull().default("3d").$type<"3d" | "2d" | "pixel">(),
    avatarBgColor: text("avatar_bg_color"),
    avatarUrl: text("avatar_url"),
    avatarDominantColor: text("avatar_dominant_color"),
    passwordHash: text("password_hash"),
    role: text("role").notNull().$type<"owner" | "admin" | "member">(),
    isActive: boolean("is_active").notNull().default(true),
    monthlyTokenLimit: bigint("monthly_token_limit", { mode: "number" }),
    quotaEnforceHardBlock: boolean("quota_enforce_hard_block").notNull().default(false),
    quotaWarn80Month: text("quota_warn_80_month"),
    quotaWarn100Month: text("quota_warn_100_month"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_users_email_active")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    deviceName: text("device_name").notNull(),
    deviceType: text("device_type")
      .notNull()
      .default("desktop")
      .$type<"desktop" | "mobile" | "tablet">(),
    os: text("os").notNull().default(""),
    browser: text("browser").notNull().default(""),
    userAgent: text("user_agent").notNull().default(""),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokeReason: text("revoke_reason"),
  },
  (t) => [
    index("idx_user_sessions_user_active")
      .on(t.userId, t.lastSeenAt)
      .where(sql`${t.revokedAt} IS NULL`),
    index("idx_user_sessions_user_device_active")
      .on(t.userId, t.deviceId)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);

export const personalAccessTokens = pgTable(
  "personal_access_tokens",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
    allowedProjectIds: uuid("allowed_project_ids").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_pat_user_id").on(t.userId)],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey(),
    publicId: text("public_id").notNull().unique().$defaultFn(() => generatePublicId()),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    repoSlug: text("repo_slug"),
    ontologyProductKey: text("ontology_product_key"),
    visibility: text("visibility")
      .notNull()
      .default("private")
      .$type<"public" | "private" | "internal">(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_projects_slug_active")
      .on(t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member").$type<"maintainer" | "member" | "viewer">(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] })],
);

export const userInvitations = pgTable(
  "user_invitations",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    role: text("role").notNull().$type<"owner" | "admin" | "member">(),
    roleIds: uuid("role_ids").array().notNull().default(sql`'{}'::uuid[]`),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_user_invitations_pending_email")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.acceptedAt} IS NULL AND ${t.revokedAt} IS NULL`),
    index("idx_user_invitations_created_at").on(t.createdAt),
  ],
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey(),
    publicId: text("public_id").notNull().unique().$defaultFn(() => generatePublicId()),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    position: integer("position").notNull().default(0),
    isSystem: boolean("is_system").notNull().default(false),
    permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_roles_slug_active")
      .on(t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roleId] }),
    index("idx_user_roles_role_id").on(t.roleId),
  ],
);

export const teams = pgTable(
  "teams",
  {
    id: uuid("id").primaryKey(),
    publicId: text("public_id").notNull().unique().$defaultFn(() => generatePublicId()),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    colorHex: text("color_hex").notNull().default("#2563EB"),
    icon: text("icon"),
    parentId: uuid("parent_id"),
    leadUserId: uuid("lead_user_id").references(() => users.id, { onDelete: "set null" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_teams_slug_active")
      .on(t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_teams_parent_position")
      .on(t.parentId, t.position)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    uniqueIndex("uq_team_members_primary_user")
      .on(t.userId)
      .where(sql`${t.isPrimary} = true`),
    index("idx_team_members_user_id").on(t.userId),
  ],
);

export const authOtps = pgTable(
  "auth_otps",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    purpose: text("purpose").notNull().$type<"login" | "password_reset">(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_auth_otps_email_purpose_created").on(sql`lower(${t.email})`, t.purpose, t.createdAt),
  ],
);

export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: uuid("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecretHash: text("client_secret_hash"),
    appSlug: text("app_slug").notNull(),
    name: text("name").notNull(),
    redirectUris: text("redirect_uris").array().notNull().default(sql`'{}'::text[]`),
    allowedOrigins: text("allowed_origins").array().notNull().default(sql`'{}'::text[]`),
    allowedScopes: text("allowed_scopes").array().notNull().default(sql`'{}'::text[]`),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method")
      .notNull()
      .default("client_secret_post")
      .$type<"none" | "client_secret_post" | "client_secret_basic">(),
    isDynamic: boolean("is_dynamic").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_oauth_clients_app_slug").on(t.appSlug)],
);

export const oauthGrants = pgTable(
  "oauth_grants",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    approvedScopes: text("approved_scopes").array().notNull().default(sql`'{}'::text[]`),
    allowedProjectIds: uuid("allowed_project_ids").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_oauth_grants_active_user_client")
      .on(t.userId, t.clientId)
      .where(sql`${t.revokedAt} IS NULL`),
    index("idx_oauth_grants_user_id").on(t.userId),
  ],
);

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey(),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => oauthGrants.id, { onDelete: "cascade" }),
    tokenType: text("token_type").notNull().$type<"code" | "access" | "refresh">(),
    tokenHash: text("token_hash").notNull().unique(),
    scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
    pkceChallenge: text("pkce_challenge"),
    pkceMethod: text("pkce_method"),
    redirectUri: text("redirect_uri"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_oauth_tokens_grant_id").on(t.grantId)],
);

// ============================================================================
// 2. ontology 컨텍스트 테이블 (레이어 1)
// ============================================================================

export const ontologyEntities = pgTable(
  "ontology_entities",
  {
    id: uuid("id").primaryKey(),
    entityKey: text("entity_key").notNull(),
    namespace: text("namespace").notNull().$type<string>(),
    domainGroup: text("domain_group").notNull().$type<string>(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    status: text("status")
      .notNull()
      .default("needs-review")
      .$type<"verified" | "inferred" | "needs-review">(),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
    searchText: text("search_text").notNull().default(""),
    embedding: vector("embedding", { dimensions: 1536 }),
    currentRevisionNo: integer("current_revision_no").notNull().default(1),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validTo: timestamp("valid_to", { withTimezone: true }),
    pinned: boolean("pinned").notNull().default(false),
    sourceChannel: text("source_channel")
      .notNull()
      .default("web")
      .$type<"web" | "mcp" | "assistant" | "system">(),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_ontology_entities_key_active")
      .on(t.entityKey)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_ontology_entities_ns_status")
      .on(t.namespace, t.status)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_ontology_entities_title_trgm")
      .using("gin", t.title.op("gin_trgm_ops"))
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_ontology_entities_validity")
      .on(t.validFrom, t.validTo)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_ontology_entities_pinned")
      .on(t.pinned, t.domainGroup)
      .where(sql`${t.deletedAt} IS NULL AND ${t.pinned} = true`),
  ],
);

export const ontologyRelations = pgTable(
  "ontology_relations",
  {
    id: uuid("id").primaryKey(),
    fromEntityId: uuid("from_entity_id")
      .notNull()
      .references(() => ontologyEntities.id, { onDelete: "cascade" }),
    toEntityId: uuid("to_entity_id")
      .notNull()
      .references(() => ontologyEntities.id, { onDelete: "cascade" }),
    relationType: text("relation_type").notNull(),
    sourceField: text("source_field").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_ontology_relations_edge").on(
      t.fromEntityId,
      t.toEntityId,
      t.relationType,
      t.sourceField,
    ),
    index("idx_ontology_relations_to").on(t.toEntityId),
    index("idx_ontology_relations_from").on(t.fromEntityId),
  ],
);

export const ontologyRevisions = pgTable(
  "ontology_revisions",
  {
    id: uuid("id").primaryKey(),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => ontologyEntities.id, { onDelete: "cascade" }),
    revisionNo: integer("revision_no").notNull(),
    changeType: text("change_type")
      .notNull()
      .$type<
        "created" | "updated" | "status_changed" | "imported" | "rolled_back" | "proposed" | "deleted"
      >(),
    statusSnapshot: text("status_snapshot")
      .notNull()
      .$type<"verified" | "inferred" | "needs-review">(),
    attributesSnapshot: jsonb("attributes_snapshot").$type<Record<string, unknown>>().notNull(),
    diffSummary: text("diff_summary"),
    reason: text("reason"),
    actorId: uuid("actor_id"),
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    sourceChannel: text("source_channel")
      .notNull()
      .default("web")
      .$type<"web" | "mcp" | "assistant" | "system">(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_ontology_revisions_entity_rev").on(t.entityId, t.revisionNo)],
);

export const kbEntityTypes = pgTable("kb_entity_types", {
  slug: text("slug").primaryKey(),
  namespace: text("namespace").notNull(),
  label: text("label").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  icon: text("icon").notNull().default("solar:document-text-linear"),
  description: text("description").notNull().default(""),
  isCore: boolean("is_core").notNull().default(false),
  requiredFields: jsonb("required_fields").$type<string[]>().notNull().default([]),
  optionalFields: jsonb("optional_fields").$type<string[]>().notNull().default([]),
  defaultTemplate: jsonb("default_template").$type<Record<string, unknown>>().notNull().default({}),
  invariantCode: text("invariant_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const kbRelationTypes = pgTable("kb_relation_types", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  inverseLabel: text("inverse_label").notNull(),
  fromTypes: jsonb("from_types").$type<string[]>().notNull().default([]),
  toTypes: jsonb("to_types").$type<string[]>().notNull().default([]),
  description: text("description").notNull().default(""),
  isCore: boolean("is_core").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const kbConstraints = pgTable("kb_constraints", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  label: text("label").notNull(),
  targetType: text("target_type").notNull(),
  ruleKind: text("rule_kind")
    .notNull()
    .$type<"no_raw_secret" | "required_relation" | "required_field" | "orphan_warning" | "expiring_soon">(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  isLocked: boolean("is_locked").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const kbProposals = pgTable(
  "kb_proposals",
  {
    id: uuid("id").primaryKey(),
    entityKey: text("entity_key").notNull(),
    domainGroup: text("domain_group").notNull(),
    kind: text("kind").notNull().$type<"create" | "update" | "supersede">(),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<"pending" | "approved" | "rejected">(),
    beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
    afterPatch: jsonb("after_patch").$type<Record<string, unknown>>().notNull().default({}),
    reason: text("reason").notNull().default(""),
    sourceChannel: text("source_channel")
      .notNull()
      .default("web")
      .$type<"web" | "mcp" | "assistant" | "system">(),
    proposedBy: uuid("proposed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_kb_proposals_status_created").on(t.status, t.createdAt),
    index("idx_kb_proposals_entity_status").on(t.entityKey, t.status),
  ],
);

// ============================================================================
// 3. catalog 컨텍스트 테이블 (레이어 2)
// ============================================================================

export const gitConnections = pgTable(
  "git_connections",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    provider: text("provider").notNull().$type<"github" | "gitlab" | "gitea">(),
    authMethod: text("auth_method").notNull().default("pat").$type<"pat" | "github_app">(),
    baseUrl: text("base_url").notNull(),
    allowPrivateNetwork: boolean("allow_private_network").notNull().default(false),
    tokenEncrypted: text("token_encrypted").notNull(),
    tokenHint: text("token_hint").notNull(),
    appId: text("app_id"),
    installationId: text("installation_id"),
    webhookSecretEncrypted: text("webhook_secret_encrypted").notNull(),
    webhookSecretHint: text("webhook_secret_hint").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    pollIntervalSeconds: integer("poll_interval_seconds").notNull().default(300),
    verifiedAccount: text("verified_account"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_git_connections_active")
      .on(t.provider, t.createdAt)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const gitConnectionRepos = pgTable(
  "git_connection_repos",
  {
    id: uuid("id").primaryKey(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => gitConnections.id, { onDelete: "cascade" }),
    repoFullName: text("repo_full_name").notNull(),
    cloneUrl: text("clone_url").notNull(),
    webUrl: text("web_url").notNull(),
    defaultBranch: text("default_branch").notNull().default("main"),
    isPrivate: boolean("is_private").notNull().default(true),
    enabled: boolean("enabled").notNull().default(true),
    activationState: text("activation_state")
      .notNull()
      .default("active")
      .$type<"candidate" | "active" | "disabled">(),
    pluginCount: integer("plugin_count").notNull().default(0),
    detectedManifestsJson: jsonb("detected_manifests_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    diagnosticsJson: jsonb("diagnostics_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    lastEtag: text("last_etag"),
    lastSyncedCommit: text("last_synced_commit"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastSyncStatus: text("last_sync_status")
      .notNull()
      .default("idle")
      .$type<"idle" | "syncing" | "success" | "failed">(),
    lastSyncError: text("last_sync_error"),
    lastSyncSummary: jsonb("last_sync_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_git_connection_repos_conn_repo").on(
      t.connectionId,
      sql`lower(${t.repoFullName})`,
    ),
    index("idx_git_connection_repos_enabled").on(t.connectionId, t.enabled),
    index("idx_git_connection_repos_activation_state").on(t.connectionId, t.activationState),
  ],
);

export const feedSources = pgTable(
  "feed_sources",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    repoUrl: text("repo_url").notNull(),
    gitRef: text("git_ref").notNull().default("main"),
    paths: text("paths").array().notNull(),
    productEntityKey: text("product_entity_key"),
    visibility: text("visibility").notNull().default("public").$type<"public" | "org_private">(),
    sourceKind: text("source_kind").notNull().default("repo").$type<"repo" | "index">(),
    enabled: boolean("enabled").notNull().default(true),
    lastEtag: text("last_etag"),
    pollIntervalSeconds: integer("poll_interval_seconds").notNull().default(300),
    diagnosticsJson: jsonb("diagnostics_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    subscribedEntriesJson: jsonb("subscribed_entries_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    lastSyncedCommit: text("last_synced_commit"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastSyncStatus: text("last_sync_status")
      .notNull()
      .default("idle")
      .$type<"idle" | "syncing" | "success" | "failed">(),
    lastSyncError: text("last_sync_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_feed_sources_slug_active")
      .on(t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid("id").primaryKey(),
    itemType: text("item_type").notNull().$type<"guide" | "skill" | "mcp" | "bundle" | "app">(),
    slug: text("slug").notNull(),
    canonicalKey: text("canonical_key").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    visibility: text("visibility")
      .notNull()
      .default("org_private")
      .$type<"public" | "org_private">(),
    origin: text("origin").notNull().default("local").$type<"local" | "synced">(),
    feedSourceId: uuid("feed_source_id").references(() => feedSources.id, {
      onDelete: "set null",
    }),
    sourceRepoId: uuid("source_repo_id").references(() => gitConnectionRepos.id, {
      onDelete: "set null",
    }),
    sourcePath: text("source_path"),
    sourceCommitSha: text("source_commit_sha"),
    sourceLastSyncedAt: timestamp("source_last_synced_at", { withTimezone: true }),
    sourceDiagnosticsJson: jsonb("source_diagnostics_json")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    sourceOrigin: text("source_origin")
      .notNull()
      .default("org")
      .$type<"official" | "org" | "external">(),
    pluginCategory: text("plugin_category")
      .notNull()
      .default("general")
      .$type<"dev" | "collab" | "general">(),
    isFeatured: boolean("is_featured").notNull().default(false),
    contextTokenEstimate: integer("context_token_estimate"),
    audience: text("audience").notNull().default("all").$type<"dev" | "ops" | "docs" | "all">(),
    runtime: text("runtime")
      .notNull()
      .default("universal")
      .$type<"workspace" | "assistant" | "universal">(),
    autonomy: text("autonomy").$type<"advisory" | "draft" | "execute" | null>(),
    tier: text("tier").$type<"core" | "domain" | "product" | null>(),
    status: text("status")
      .notNull()
      .default("needs-review")
      .$type<"verified" | "inferred" | "needs-review">(),
    version: text("version").notNull().default("0.1.0"),
    iconUrl: text("icon_url"),
    homepageUrl: text("homepage_url"),
    screenshots: jsonb("screenshots").$type<string[]>().notNull().default([]),
    activation: jsonb("activation").$type<Record<string, unknown>>().notNull().default({}),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    spec: jsonb("spec").$type<Record<string, unknown>>().notNull().default({}),
    contentBody: text("content_body"),
    contentHash: text("content_hash"),
    searchText: text("search_text").notNull().default(""),
    embedding: vector("embedding", { dimensions: 1536 }),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_catalog_items_canonical_active")
      .on(t.canonicalKey)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_catalog_items_type_vis_status")
      .on(t.itemType, t.visibility, t.status)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_catalog_items_plugin_category")
      .on(t.pluginCategory, t.isFeatured)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_catalog_items_title_trgm")
      .using("gin", t.title.op("gin_trgm_ops"))
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const catalogSkillFiles = pgTable(
  "catalog_skill_files",
  {
    id: uuid("id").primaryKey(),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    relPath: text("rel_path").notNull(),
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    blobSha256: text("blob_sha256"),
    mimeType: text("mime_type").notNull().default("text/markdown; charset=utf-8"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    isBinary: boolean("is_binary").notNull().default(false),
    executable: boolean("executable").notNull().default(false),
    lineCount: integer("line_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_catalog_skill_files_item_path").on(t.catalogItemId, t.relPath)],
);

export const catalogEntityRefs = pgTable(
  "catalog_entity_refs",
  {
    id: uuid("id").primaryKey(),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    targetEntityKey: text("target_entity_key").notNull(),
    refField: text("ref_field").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_catalog_entity_refs_edge").on(
      t.catalogItemId,
      t.targetEntityKey,
      t.refField,
    ),
    index("idx_catalog_entity_refs_target").on(t.targetEntityKey),
  ],
);

export const catalogBundleMembers = pgTable(
  "catalog_bundle_members",
  {
    bundleItemId: uuid("bundle_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    memberItemId: uuid("member_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.bundleItemId, t.memberItemId] })],
);

export const pluginSkills = pgTable(
  "plugin_skills",
  {
    id: uuid("id").primaryKey(),
    pluginItemId: uuid("plugin_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    runtime: text("runtime")
      .notNull()
      .default("universal")
      .$type<"workspace" | "assistant" | "universal">(),
    requiresJson: jsonb("requires_json").$type<string[]>().notNull().default([]),
    deliveryHint: text("delivery_hint")
      .notNull()
      .default("skill")
      .$type<"skill" | "agents_routed">(),
    contentBody: text("content_body").notNull(),
    contentHash: text("content_hash").notNull(),
    descriptionTokenEstimate: integer("description_token_estimate").notNull().default(0),
    bodyTokenEstimate: integer("body_token_estimate").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_plugin_skills_item_slug").on(t.pluginItemId, t.slug),
    index("idx_plugin_skills_item_sort").on(t.pluginItemId, t.sortOrder, t.slug),
  ],
);

export const pluginSkillFiles = pgTable(
  "plugin_skill_files",
  {
    id: uuid("id").primaryKey(),
    pluginSkillId: uuid("plugin_skill_id")
      .notNull()
      .references(() => pluginSkills.id, { onDelete: "cascade" }),
    relPath: text("rel_path").notNull(),
    content: text("content").notNull().default(""),
    contentHash: text("content_hash").notNull(),
    blobSha256: text("blob_sha256"),
    mimeType: text("mime_type").notNull().default("text/markdown; charset=utf-8"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    isBinary: boolean("is_binary").notNull().default(false),
    executable: boolean("executable").notNull().default(false),
    lineCount: integer("line_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_plugin_skill_files_skill_path").on(t.pluginSkillId, t.relPath),
    index("idx_plugin_skill_files_blob")
      .on(t.blobSha256)
      .where(sql`${t.blobSha256} IS NOT NULL`),
  ],
);

export const pluginMcpServers = pgTable(
  "plugin_mcp_servers",
  {
    id: uuid("id").primaryKey(),
    pluginItemId: uuid("plugin_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    serverKey: text("server_key").notNull().default("default"),
    title: text("title").notNull(),
    transport: text("transport").notNull().default("http").$type<"http" | "sse">(),
    mcpUrl: text("mcp_url").notNull(),
    headersJson: jsonb("headers_json").$type<Record<string, string>>().notNull().default({}),
    cachedToolCount: integer("cached_tool_count").notNull().default(0),
    cachedToolsTokenEstimate: integer("cached_tools_token_estimate").notNull().default(0),
    cachedToolsJson: jsonb("cached_tools_json")
      .$type<Array<{ name: string; description: string; tokenEstimate: number }>>()
      .notNull()
      .default([]),
    toolsSyncedAt: timestamp("tools_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_plugin_mcp_servers_item_key").on(t.pluginItemId, t.serverKey)],
);

export const catalogItemRevisions = pgTable(
  "catalog_item_revisions",
  {
    id: uuid("id").primaryKey(),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    contentHash: text("content_hash").notNull(),
    contentBody: text("content_body"),
    filesJson: jsonb("files_json")
      .$type<
        Array<{
          relPath: string;
          contentHash: string;
          blobSha256?: string;
          mimeType?: string;
          sizeBytes?: number;
          isBinary?: boolean;
          executable?: boolean;
          content?: string;
        }>
      >()
      .notNull()
      .default([]),
    changelog: text("changelog").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_catalog_item_revisions_item_version").on(t.catalogItemId, t.version),
    index("idx_catalog_item_revisions_item_created").on(t.catalogItemId, t.createdAt),
  ],
);

export const projectContextBindings = pgTable(
  "project_context_bindings",
  {
    id: uuid("id").primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    targetPath: text("target_path").notNull(),
    lockedVersion: text("locked_version").notNull(),
    baseHash: text("base_hash").notNull(),
    lastObservedHash: text("last_observed_hash"),
    mode: text("mode").notNull().default("tracked").$type<"tracked" | "frozen">(),
    frozenReason: text("frozen_reason"),
    driftStatus: text("drift_status")
      .notNull()
      .default("up_to_date")
      .$type<"up_to_date" | "outdated" | "drifted" | "frozen">(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).notNull().defaultNow(),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_project_context_bindings_proj_item").on(t.projectId, t.catalogItemId),
    index("idx_project_context_bindings_project").on(t.projectId, t.driftStatus),
  ],
);

export const catalogProposals = pgTable(
  "catalog_proposals",
  {
    id: uuid("id").primaryKey(),
    targetItemId: uuid("target_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    sourceProjectId: uuid("source_project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    baseVersion: text("base_version").notNull(),
    proposedContentBody: text("proposed_content_body"),
    proposedFilesJson: jsonb("proposed_files_json")
      .$type<
        Array<{
          relPath: string;
          contentHash: string;
          blobSha256?: string;
          mimeType?: string;
          sizeBytes?: number;
          isBinary?: boolean;
          executable?: boolean;
          content?: string;
        }>
      >()
      .notNull()
      .default([]),
    summary: text("summary").notNull(),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<"pending" | "approved" | "rejected">(),
    publishedVersion: text("published_version"),
    reviewNote: text("review_note"),
    proposedBy: uuid("proposed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_catalog_proposals_status_created").on(t.status, t.createdAt),
    index("idx_catalog_proposals_item").on(t.targetItemId, t.createdAt),
  ],
);

// ============================================================================
// 4. mcp 컨텍스트 테이블 (레이어 3)
// ============================================================================

export const mcpAuditLogs = pgTable(
  "mcp_audit_logs",
  {
    id: uuid("id").primaryKey(),
    traceId: text("trace_id").notNull(),
    userId: uuid("user_id"),
    patId: uuid("pat_id"),
    projectSlug: text("project_slug"),
    guardMode: text("guard_mode")
      .notNull()
      .$type<
        "project_query" | "marker_verified" | "initialize_open" | "pat_org_open" | "rejected"
      >(),
    method: text("method").notNull(),
    targetName: text("target_name"),
    status: text("status").notNull().$type<"ok" | "denied" | "error">(),
    latencyMs: integer("latency_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_mcp_audit_logs_created_at").on(t.createdAt),
    index("idx_mcp_audit_logs_project").on(t.projectSlug, t.createdAt),
  ],
);

// ============================================================================
// 5. feed 컨텍스트 테이블 (에이전트 보고 · 팀 소식 피드)
// ============================================================================

export const feedPosts = pgTable(
  "feed_posts",
  {
    id: uuid("id").primaryKey(),
    authorType: text("author_type").notNull().$type<"user" | "agent" | "system">(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    authorHandle: text("author_handle").notNull(),
    authorAvatarStyle: text("author_avatar_style")
      .notNull()
      .default("aura")
      .$type<"aura" | "pastel" | "tile">(),
    authorBadge: text("author_badge"),
    postKind: text("post_kind")
      .notNull()
      .default("post")
      .$type<"post" | "agent_report" | "announcement" | "approval_notice">(),
    visibility: text("visibility")
      .notNull()
      .default("org")
      .$type<"org" | "project" | "admin_only">(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    title: text("title").notNull().default(""),
    body: text("body").notNull(),
    media: jsonb("media")
      .$type<
        Array<{
          url: string;
          alt: string;
          mimeType?: string;
        }>
      >()
      .notNull()
      .default([]),
    linkPreviews: jsonb("link_previews")
      .$type<
        Array<{
          url: string;
          title: string;
          description: string;
          imageUrl: string | null;
          siteName: string | null;
          hostname: string;
        }>
      >()
      .notNull()
      .default([]),
    entityRefs: text("entity_refs").array().notNull().default(sql`'{}'::text[]`),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    pinned: boolean("pinned").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_feed_posts_visibility_kind")
      .on(t.visibility, t.postKind, t.createdAt)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_feed_posts_title_trgm")
      .using("gin", t.title.op("gin_trgm_ops"))
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const feedReactions = pgTable(
  "feed_reactions",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => feedPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji")
      .notNull()
      .$type<"thumbs_up" | "heart" | "sparkles" | "rocket" | "eyes">(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId, t.emoji] }),
    index("idx_feed_reactions_post").on(t.postId),
  ],
);

// ============================================================================
// 6. assistant 컨텍스트 테이블 (1:1 개인 비서 · LLM 프로바이더 · 기억 · 승인)
// ============================================================================

export const llmProviders = pgTable(
  "llm_providers",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    providerType: text("provider_type")
      .notNull()
      .$type<"openai" | "anthropic" | "google" | "openai_compatible">(),
    baseUrl: text("base_url"),
    defaultModel: text("default_model").notNull(),
    apiKeyEncrypted: text("api_key_encrypted").notNull(),
    apiKeyHint: text("api_key_hint").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_llm_providers_single_default")
      .on(t.isDefault)
      .where(sql`${t.isDefault} = true AND ${t.deletedAt} IS NULL`),
  ],
);

export const assistantProfiles = pgTable(
  "assistant_profiles",
  {
    id: uuid("id").primaryKey(),
    publicId: text("public_id").notNull().unique().$defaultFn(() => generatePublicId()),
    scope: text("scope").notNull().default("personal").$type<"personal" | "team" | "org">(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull().default("Cowork 에이전트"),
    description: text("description").notNull().default(""),
    avatarShape: text("avatar_shape").notNull().default("cat"),
    avatarColor: text("avatar_color").notNull().default("emerald"),
    avatarStyle: text("avatar_style").notNull().default("3d").$type<"3d" | "2d" | "pixel">(),
    avatarUrl: text("avatar_url"),
    avatarDominantColor: text("avatar_dominant_color"),
    handle: text("handle"),
    engine: text("engine")
      .notNull()
      .default("builtin")
      .$type<"builtin" | "claude_code" | "codex" | "custom_acp">(),
    acpEndpoint: text("acp_endpoint").notNull().default(""),
    thinkingLevel: text("thinking_level")
      .notNull()
      .default("보통")
      .$type<"꺼짐" | "낮음" | "보통" | "높음">(),
    invokeScope: text("invoke_scope")
      .notNull()
      .default("전체")
      .$type<"전체" | "지정 팀" | "초대 방">(),
    coreConnectionsJson: jsonb("core_connections_json")
      .$type<{ knowledge: boolean; feed: boolean; memory: boolean }>()
      .notNull()
      .default({ knowledge: true, feed: true, memory: true }),
    disabledEquipmentKeys: text("disabled_equipment_keys")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    routines: jsonb("routines")
      .$type<
        Array<{
          id: string;
          title: string;
          prompt: string;
          schedule: string;
          postToFeed: boolean;
          enabled: boolean;
          lastRunAt: string | null;
        }>
      >()
      .notNull()
      .default([]),
    isDefault: boolean("is_default").notNull().default(false),
    systemInstructions: text("system_instructions").notNull().default(""),
    preferredProviderId: uuid("preferred_provider_id").references(() => llmProviders.id, {
      onDelete: "set null",
    }),
    preferredModel: text("preferred_model"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_assistant_profiles_scope_active")
      .on(t.scope, t.ownerUserId, t.updatedAt)
      .where(sql`${t.deletedAt} IS NULL`),
    uniqueIndex("uq_assistant_profiles_default_personal")
      .on(t.ownerUserId)
      .where(sql`${t.scope} = 'personal' AND ${t.isDefault} = true AND ${t.deletedAt} IS NULL`),
  ],
);

export const assistantEquipments = pgTable(
  "assistant_equipments",
  {
    id: uuid("id").primaryKey(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => assistantProfiles.id, { onDelete: "cascade" }),
    itemType: text("item_type").notNull().$type<"skill" | "mcp" | "app" | "guide" | "bundle">(),
    canonicalKey: text("canonical_key").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    permissionMode: text("permission_mode")
      .notNull()
      .default("ask_write")
      .$type<"read_only" | "ask_write" | "auto_allow">(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_assistant_equipments_profile_key").on(t.profileId, t.canonicalKey),
    index("idx_assistant_equipments_canonical_key").on(t.canonicalKey),
  ],
);

export const assistantMemories = pgTable(
  "assistant_memories",
  {
    id: uuid("id").primaryKey(),
    scope: text("scope").notNull().default("personal").$type<"personal" | "team" | "org">(),
    profileId: uuid("profile_id").references(() => assistantProfiles.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => chatRooms.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: text("category")
      .notNull()
      .default("preference")
      .$type<"preference" | "fact" | "workflow" | "project">(),
    content: text("content").notNull(),
    importance: integer("importance").notNull().default(3),
    sourceThreadId: uuid("source_thread_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_assistant_memories_owner_active")
      .on(t.ownerUserId, t.importance, t.updatedAt)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_assistant_memories_profile_active")
      .on(t.profileId, t.importance, t.updatedAt)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_assistant_memories_room_active")
      .on(t.roomId, t.importance, t.updatedAt)
      .where(sql`${t.deletedAt} IS NULL AND ${t.roomId} IS NOT NULL`),
  ],
);

export const assistantThreads = pgTable(
  "assistant_threads",
  {
    id: uuid("id").primaryKey(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => assistantProfiles.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("새 대화"),
    rollingSummary: text("rolling_summary").notNull().default(""),
    summarizedUntilSeq: integer("summarized_until_seq").notNull().default(0),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_assistant_threads_owner_recent")
      .on(t.ownerUserId, t.lastMessageAt)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const assistantMessages = pgTable(
  "assistant_messages",
  {
    id: uuid("id").primaryKey(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => assistantThreads.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    role: text("role").notNull().$type<"user" | "assistant">(),
    content: text("content").notNull().default(""),
    toolCalls: jsonb("tool_calls")
      .$type<
        Array<{
          callId: string;
          toolName: string;
          source: "core" | "mcp";
          args: Record<string, unknown>;
          resultPreview: string;
          status: "ok" | "approval_required" | "error";
        }>
      >()
      .notNull()
      .default([]),
    modelUsed: text("model_used"),
    billingSource: text("billing_source")
      .notNull()
      .default("org")
      .$type<"org" | "personal">(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    estimatedCostUsd: doublePrecision("estimated_cost_usd").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_assistant_messages_thread_seq").on(t.threadId, t.seq)],
);

export const assistantApprovals = pgTable(
  "assistant_approvals",
  {
    id: uuid("id").primaryKey(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => assistantThreads.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => assistantMessages.id, { onDelete: "set null" }),
    toolName: text("tool_name").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    toolArgs: jsonb("tool_args").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<"pending" | "executed" | "rejected" | "failed">(),
    resultSummary: text("result_summary"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_assistant_approvals_thread").on(t.threadId, t.createdAt),
    index("idx_assistant_approvals_owner_status").on(t.ownerUserId, t.status, t.createdAt),
  ],
);

// ============================================================================
// 6. branding 컨텍스트 테이블 (워크스페이스 이름 · 로고 · PWA 브랜딩)
// ============================================================================

export const workspaceBranding = pgTable("workspace_branding", {
  id: text("id").primaryKey(),
  hostId: uuid("host_id").notNull().defaultRandom(),
  name: text("name").notNull().default("Cowork"),
  tagline: text("tagline").notNull().default("팀의 대화와 사내 앱이 모이는 공간"),
  themeColor: text("theme_color").notNull().default("#111318"),
  logoVersion: integer("logo_version").notNull().default(0),
  logoFile: text("logo_file"),
  faviconFile: text("favicon_file"),
  appleTouchIconFile: text("apple_touch_icon_file"),
  icon192File: text("icon_192_file"),
  icon512File: text("icon_512_file"),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceSmtpSettings = pgTable("workspace_smtp_settings", {
  id: integer("id").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  requireEmailMfa: boolean("require_email_mfa").notNull().default(false),
  host: text("host"),
  port: integer("port"),
  secure: boolean("secure").notNull().default(true),
  username: text("username"),
  passwordEncrypted: text("password_encrypted"),
  passwordHint: text("password_hint").notNull().default(""),
  fromAddress: text("from_address"),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceStorageSettings = pgTable("workspace_storage_settings", {
  id: integer("id").primaryKey(),
  driver: text("driver")
    .notNull()
    .default("local_cas")
    .$type<"local_cas" | "s3" | "r2" | "custom">(),
  bucket: text("bucket").notNull().default(""),
  region: text("region").notNull().default("auto"),
  endpoint: text("endpoint").notNull().default(""),
  accessKeyId: text("access_key_id").notNull().default(""),
  secretAccessKeyEncrypted: text("secret_access_key_encrypted"),
  publicCdnUrl: text("public_cdn_url").notNull().default(""),
  pathStyle: boolean("path_style").notNull().default(false),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userPreferences = pgTable("user_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  bio: text("bio").notNull().default(""),
  timezone: text("timezone").notNull().default("Asia/Seoul (UTC+9)"),
  statusPresetsJson: jsonb("status_presets_json")
    .$type<Array<{ id: string; label: string; clearLabel: string }>>()
    .notNull()
    .default([
      { id: "focus", label: "집중 작업 중", clearLabel: "2시간" },
      { id: "meeting", label: "회의 중", clearLabel: "1시간" },
      { id: "lunch", label: "점심 식사", clearLabel: "1시간" },
      { id: "vacation", label: "휴가 중", clearLabel: "직접 해제" },
    ]),
  notificationPrefsJson: jsonb("notification_prefs_json")
    .$type<{
      globalLevel: "all" | "mentions" | "off";
      dndEnabled: boolean;
      dndStart: string;
      dndEnd: string;
      dndWeekends: boolean;
      pushEnabled: boolean;
      emailDigestEnabled: boolean;
      approvalPriorityEnabled: boolean;
      soundEnabled: boolean;
      keywords: string[];
      mobilePushDelaySeconds?: 0 | 15 | 30 | 60;
    }>()
    .notNull()
    .default({
      globalLevel: "mentions",
      dndEnabled: true,
      dndStart: "19:00",
      dndEnd: "09:00",
      dndWeekends: true,
      pushEnabled: true,
      emailDigestEnabled: true,
      approvalPriorityEnabled: true,
      soundEnabled: false,
      keywords: ["장애", "배포", "긴급"],
    }),
  chatPrefsJson: jsonb("chat_prefs_json")
    .$type<{
      sendKey: "enter" | "ctrl_enter";
      density: "comfortable" | "compact";
      clockFormat: "24h" | "12h";
      linkPreviews: boolean;
      codeWrap: boolean;
      expandThinking: boolean;
      showToolPayload: boolean;
      showModelMeta: boolean;
      allowedTools: Array<{
        id: string;
        toolName: string;
        scopeLabel: string;
        grantedDate: string;
      }>;
    }>()
    .notNull()
    .default({
      sendKey: "enter",
      density: "comfortable",
      clockFormat: "24h",
      linkPreviews: true,
      codeWrap: true,
      expandThinking: false,
      showToolPayload: true,
      showModelMeta: true,
      allowedTools: [],
    }),
  presenceStatus: text("presence_status")
    .notNull()
    .default("online")
    .$type<"online" | "away" | "dnd" | "offline">(),
  statusMessage: text("status_message").notNull().default(""),
  statusClearLabel: text("status_clear_label").notNull().default("지우지 않음"),
  statusUpdatedAt: timestamp("status_updated_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 7. 인앱 플랫폼 · 파운데이션 테이블 (ADR 0007)
// ============================================================================

export const appManifests = pgTable("app_manifests", {
  catalogItemId: uuid("catalog_item_id")
    .primaryKey()
    .references(() => catalogItems.id, { onDelete: "cascade" }),
  launchUrl: text("launch_url").notNull(),
  adminUrl: text("admin_url"),
  mcpUrl: text("mcp_url"),
  allowedOrigins: text("allowed_origins").array().notNull().default(sql`'{}'::text[]`),
  authMode: text("auth_mode").notNull().default("none").$type<"none" | "oauth">(),
  oauthClientId: text("oauth_client_id"),
  requestedScopes: text("requested_scopes").array().notNull().default(sql`'{}'::text[]`),
  browserPermissions: text("browser_permissions").array().notNull().default(sql`'{}'::text[]`),
  allowedGroupIds: uuid("allowed_group_ids").array().notNull().default(sql`'{}'::uuid[]`),
  allowedRoleIds: uuid("allowed_role_ids").array().notNull().default(sql`'{}'::uuid[]`),
  capabilities: text("capabilities")
    .array()
    .notNull()
    .default(sql`ARRAY['ui']::text[]`),
  approvalStatus: text("approval_status")
    .notNull()
    .default("approved")
    .$type<"pending_install" | "approved" | "pending_reapproval">(),
  pendingManifestJson: jsonb("pending_manifest_json").$type<Record<string, unknown> | null>(),
  sourceRepoId: uuid("source_repo_id").references(() => gitConnectionRepos.id, {
    onDelete: "set null",
  }),
  sourcePath: text("source_path"),
  sourceDisconnected: boolean("source_disconnected").notNull().default(false),
  sourceDisconnectedReason: text("source_disconnected_reason"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userAppFavorites = pgTable(
  "user_app_favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.catalogItemId] }),
    index("idx_user_app_favorites_user_pos").on(t.userId, t.position, t.createdAt),
  ],
);

export const appInstallations = pgTable(
  "app_installations",
  {
    id: uuid("id").primaryKey(),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    scope: text("scope").notNull().$type<"org" | "personal">(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    pinned: boolean("pinned").notNull().default(false),
    sidebarVisible: boolean("sidebar_visible").notNull().default(true),
    sidebarOrder: integer("sidebar_order").notNull().default(100),
    installedAt: timestamp("installed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_app_installations_org")
      .on(t.catalogItemId)
      .where(sql`${t.scope} = 'org'`),
    uniqueIndex("uq_app_installations_personal")
      .on(t.catalogItemId, t.userId)
      .where(sql`${t.scope} = 'personal'`),
    index("idx_app_installations_user_id")
      .on(t.userId)
      .where(sql`${t.userId} IS NOT NULL`),
  ],
);

export const userPluginSidebarPrefs = pgTable(
  "user_plugin_sidebar_prefs",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    hidden: boolean("hidden"),
    position: integer("position"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.catalogItemId] }),
    index("idx_user_plugin_sidebar_prefs_item").on(t.catalogItemId),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appSlug: text("app_slug"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    deepLinkPath: text("deep_link_path"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_notifications_user_unread_created").on(t.userId, t.readAt, t.createdAt)],
);

export const workspacePushConfig = pgTable("workspace_push_config", {
  id: text("id").primaryKey().default("default"),
  vapidPublicKey: text("vapid_public_key").notNull(),
  vapidPrivateKeyEncrypted: text("vapid_private_key_encrypted").notNull(),
  vapidSubject: text("vapid_subject").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").references(() => userSessions.id, { onDelete: "set null" }),
    provider: text("provider")
      .notNull()
      .default("web_push")
      .$type<"web_push" | "fcm" | "apns">(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh"),
    auth: text("auth"),
    deviceLabel: text("device_label").notNull().default(""),
    status: text("status")
      .notNull()
      .default("active")
      .$type<"active" | "expired" | "revoked">(),
    failureCount: integer("failure_count").notNull().default(0),
    lastError: text("last_error"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastPushedAt: timestamp("last_pushed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_push_subscriptions_user_status").on(t.userId, t.status),
    index("idx_push_subscriptions_session_id").on(t.sessionId),
  ],
);

export const storageBlobs = pgTable(
  "storage_blobs",
  {
    id: uuid("id").primaryKey(),
    storageDriver: text("storage_driver")
      .notNull()
      .default("local_cas")
      .$type<"local_cas" | "s3" | "r2">(),
    storageKey: text("storage_key").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    dominantColor: text("dominant_color"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_storage_blobs_driver_checksum")
      .on(t.storageDriver, t.checksumSha256)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const storageBlobVariants = pgTable(
  "storage_blob_variants",
  {
    id: uuid("id").primaryKey(),
    blobId: uuid("blob_id")
      .notNull()
      .references(() => storageBlobs.id, { onDelete: "cascade" }),
    variationDigest: text("variation_digest").notNull(),
    storageDriver: text("storage_driver")
      .notNull()
      .default("local_cas")
      .$type<"local_cas" | "s3" | "r2">(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_storage_blob_variants_blob_variation").on(t.blobId, t.variationDigest),
  ],
);

export const storageAttachments = pgTable(
  "storage_attachments",
  {
    id: uuid("id").primaryKey(),
    blobId: uuid("blob_id")
      .notNull()
      .references(() => storageBlobs.id, { onDelete: "restrict" }),
    ownerType: text("owner_type").notNull(),
    ownerId: uuid("owner_id").notNull(),
    name: text("name").notNull().default("attachment"),
    position: integer("position").notNull().default(0),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_storage_attachments_owner")
      .on(t.ownerType, t.ownerId, t.name, t.position)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_storage_attachments_blob")
      .on(t.blobId)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const appFiles = pgTable(
  "app_files",
  {
    id: uuid("id").primaryKey(),
    appSlug: text("app_slug").notNull(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    blobSha256: text("blob_sha256").notNull(),
    blobId: uuid("blob_id").references(() => storageBlobs.id, { onDelete: "set null" }),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    dominantColor: text("dominant_color"),
    hasThumbnail: boolean("has_thumbnail").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_app_files_app_owner_created")
      .on(t.appSlug, t.ownerUserId, t.createdAt)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    appSlug: text("app_slug"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_audit_logs_created_at").on(t.createdAt),
    index("idx_audit_logs_action_created_at").on(t.action, t.createdAt),
  ],
);

// ============================================================================
// 8. 통합 메시징 · 첨부 · 자율 봇 스케줄 테이블 (ADR 0008)
// ============================================================================

export const chatRooms = pgTable(
  "chat_rooms",
  {
    id: uuid("id").primaryKey(),
    publicId: text("public_id").notNull().unique().$defaultFn(() => generatePublicId()),
    kind: text("kind").notNull().$type<"dm" | "group" | "bot_dm">(),
    directKey: text("direct_key"),
    name: text("name").notNull().default(""),
    description: text("description").notNull().default(""),
    roomType: text("room_type")
      .notNull()
      .default("channel_public")
      .$type<"channel_public" | "channel_private" | "group">(),
    defaultBotIds: uuid("default_bot_ids").array().notNull().default(sql`'{}'::uuid[]`),
    overrideModel: text("override_model"),
    overrideThinking: text("override_thinking").$type<"꺼짐" | "낮음" | "보통" | "높음" | null>(),
    approvalPolicy: text("approval_policy")
      .notNull()
      .default("read_auto")
      .$type<"ask_all" | "read_auto" | "trusted_read">(),
    retentionDays: integer("retention_days").notNull().default(0),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    primaryBotId: uuid("primary_bot_id").references(() => assistantProfiles.id, {
      onDelete: "set null",
    }),
    lastSeq: integer("last_seq").notNull().default(0),
    contextResetSeq: integer("context_reset_seq").notNull().default(0),
    rollingSummary: text("rolling_summary").notNull().default(""),
    summarizedUntilSeq: integer("summarized_until_seq").notNull().default(0),
    lastMessagePreview: text("last_message_preview").notNull().default(""),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_chat_rooms_direct_key")
      .on(t.directKey)
      .where(sql`${t.directKey} IS NOT NULL AND ${t.archivedAt} IS NULL`),
    index("idx_chat_rooms_last_message")
      .on(t.lastMessageAt)
      .where(sql`${t.archivedAt} IS NULL`),
  ],
);

export const chatRoomMembers = pgTable(
  "chat_room_members",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    memberType: text("member_type").notNull().$type<"user" | "bot">(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    botId: uuid("bot_id").references(() => assistantProfiles.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member").$type<"owner" | "member">(),
    lastReadSeq: integer("last_read_seq").notNull().default(0),
    pinned: boolean("pinned").notNull().default(false),
    muted: boolean("muted").notNull().default(false),
    notifyMode: text("notify_mode")
      .notNull()
      .default("mentions")
      .$type<"all" | "mentions" | "mute">(),
    hidden: boolean("hidden").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_chat_room_members_user_active")
      .on(t.roomId, t.userId)
      .where(sql`${t.memberType} = 'user' AND ${t.leftAt} IS NULL`),
    uniqueIndex("uq_chat_room_members_bot_active")
      .on(t.roomId, t.botId)
      .where(sql`${t.memberType} = 'bot' AND ${t.leftAt} IS NULL`),
    index("idx_chat_room_members_user_rooms")
      .on(t.userId, t.pinned, t.roomId)
      .where(sql`${t.memberType} = 'user' AND ${t.leftAt} IS NULL`),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    clientMsgId: text("client_msg_id"),
    senderType: text("sender_type").notNull().$type<"user" | "bot" | "system">(),
    senderUserId: uuid("sender_user_id").references(() => users.id, { onDelete: "set null" }),
    senderBotId: uuid("sender_bot_id").references(() => assistantProfiles.id, {
      onDelete: "set null",
    }),
    messageKind: text("message_kind")
      .notNull()
      .default("text")
      .$type<"text" | "system" | "context_reset" | "proactive">(),
    bodyText: text("body_text").notNull().default(""),
    bodyDoc: jsonb("body_doc").$type<Record<string, unknown> | null>(),
    replyToMessageId: uuid("reply_to_message_id"),
    mentionsJson: jsonb("mentions_json")
      .$type<Array<{ kind: "user" | "bot" | "entity"; id: string; label: string }>>()
      .notNull()
      .default([]),
    toolCallsJson: jsonb("tool_calls_json")
      .$type<
        Array<{
          callId: string;
          toolName: string;
          source: "core" | "mcp";
          args: Record<string, unknown>;
          resultPreview: string;
          status: "ok" | "approval_required" | "error";
        }>
      >()
      .notNull()
      .default([]),
    modelUsed: text("model_used"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_chat_messages_room_seq").on(t.roomId, t.seq),
    uniqueIndex("uq_chat_messages_room_client_id")
      .on(t.roomId, t.clientMsgId)
      .where(sql`${t.clientMsgId} IS NOT NULL`),
    index("idx_chat_messages_body_trgm")
      .using("gin", t.bodyText.op("gin_trgm_ops"))
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const chatAttachments = pgTable(
  "chat_attachments",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => chatMessages.id, { onDelete: "cascade" }),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageDriver: text("storage_driver")
      .notNull()
      .default("local_cas")
      .$type<"local_cas" | "s3" | "r2">(),
    storageKey: text("storage_key").notNull(),
    blobId: uuid("blob_id").references(() => storageBlobs.id, { onDelete: "set null" }),
    width: integer("width"),
    height: integer("height"),
    dominantColor: text("dominant_color"),
    hasThumbnail: boolean("has_thumbnail").notNull().default(false),
    hasDisplayVariant: boolean("has_display_variant").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_chat_attachments_message")
      .on(t.messageId)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_chat_attachments_room_created")
      .on(t.roomId, t.createdAt)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const chatMessageReactions = pgTable(
  "chat_message_reactions",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.userId, t.emoji] }),
    index("idx_chat_message_reactions_message").on(t.messageId),
  ],
);

export const chatBotRuns = pgTable(
  "chat_bot_runs",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    botId: uuid("bot_id")
      .notNull()
      .references(() => assistantProfiles.id, { onDelete: "cascade" }),
    triggerType: text("trigger_type").notNull().$type<"dm" | "mention" | "command" | "schedule">(),
    triggerMessageId: uuid("trigger_message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    responseMessageId: uuid("response_message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    scheduleId: uuid("schedule_id"),
    status: text("status")
      .notNull()
      .default("running")
      .$type<"running" | "completed" | "failed" | "cancelled">(),
    modelUsed: text("model_used"),
    billingSource: text("billing_source")
      .notNull()
      .default("org")
      .$type<"org" | "personal">(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    estimatedCostUsd: doublePrecision("estimated_cost_usd").notNull().default(0),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_chat_bot_runs_room_started").on(t.roomId, t.startedAt),
    index("idx_chat_bot_runs_bot_started").on(t.botId, t.startedAt),
  ],
);

export const chatApprovals = pgTable(
  "chat_approvals",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    botId: uuid("bot_id").references(() => assistantProfiles.id, { onDelete: "set null" }),
    requestedByUserId: uuid("requested_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    toolName: text("tool_name").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    toolArgs: jsonb("tool_args").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<"pending" | "executed" | "rejected" | "failed">(),
    resultSummary: text("result_summary"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_chat_approvals_room").on(t.roomId, t.createdAt),
    index("idx_chat_approvals_requester_status").on(t.requestedByUserId, t.status, t.createdAt),
  ],
);

export const botSchedules = pgTable(
  "bot_schedules",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    botId: uuid("bot_id")
      .notNull()
      .references(() => assistantProfiles.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    prompt: text("prompt").notNull(),
    scheduleKind: text("schedule_kind").notNull().$type<"once" | "cron">(),
    cronExpr: text("cron_expr"),
    runAt: timestamp("run_at", { withTimezone: true }),
    timezone: text("timezone").notNull().default("Asia/Seoul"),
    enabled: boolean("enabled").notNull().default(true),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastStatus: text("last_status").$type<"ok" | "failed" | "skipped" | null>(),
    lastError: text("last_error"),
    notifyOnComplete: boolean("notify_on_complete").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_bot_schedules_due")
      .on(t.nextRunAt)
      .where(sql`${t.enabled} = true AND ${t.deletedAt} IS NULL AND ${t.nextRunAt} IS NOT NULL`),
    index("idx_bot_schedules_room")
      .on(t.roomId, t.createdAt)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const chatMessageBookmarks = pgTable(
  "chat_message_bookmarks",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.messageId] }),
    index("idx_chat_message_bookmarks_user_saved").on(t.userId, t.savedAt),
  ],
);

export const workspaceMessagingPolicy = pgTable("workspace_messaging_policy", {
  id: integer("id").primaryKey(),
  defaultChannelIds: uuid("default_channel_ids").array().notNull().default(sql`'{}'::uuid[]`),
  editWindowHours: integer("edit_window_hours").notNull().default(24),
  maxAttachmentMb: integer("max_attachment_mb").notNull().default(25),
  linkPreviewEnabled: boolean("link_preview_enabled").notNull().default(true),
  approvalRoles: text("approval_roles")
    .array()
    .notNull()
    .default(sql`ARRAY['소유자','관리자']::text[]`),
  monthlyBudgetUsd: integer("monthly_budget_usd").notNull().default(250),
  allowModelOverride: boolean("allow_model_override").notNull().default(true),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 9. 통합 캘린더 테이블 (ADR 0015)
// ============================================================================

export const calendars = pgTable(
  "calendars",
  {
    id: uuid("id").primaryKey(),
    scopeType: text("scope_type")
      .notNull()
      .$type<"workspace" | "team" | "personal" | "external">(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    colorToken: text("color_token")
      .notNull()
      .default("primary")
      .$type<"primary" | "info" | "warning" | "success" | "danger" | "neutral">(),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "cascade" }),
    sourceAppSlug: text("source_app_slug"),
    isDefault: boolean("is_default").notNull().default(false),
    isReadOnly: boolean("is_read_only").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_calendars_source_app_slug")
      .on(t.sourceAppSlug)
      .where(sql`${t.sourceAppSlug} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    uniqueIndex("uq_calendars_team_active")
      .on(t.teamId)
      .where(sql`${t.scopeType} = 'team' AND ${t.teamId} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    uniqueIndex("uq_calendars_personal_default")
      .on(t.ownerUserId)
      .where(
        sql`${t.scopeType} = 'personal' AND ${t.isDefault} = true AND ${t.deletedAt} IS NULL`,
      ),
    uniqueIndex("uq_calendars_workspace_default")
      .on(t.scopeType)
      .where(
        sql`${t.scopeType} = 'workspace' AND ${t.isDefault} = true AND ${t.deletedAt} IS NULL`,
      ),
    index("idx_calendars_owner_active")
      .on(t.ownerUserId)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").primaryKey(),
    calendarId: uuid("calendar_id")
      .notNull()
      .references(() => calendars.id, { onDelete: "cascade" }),
    externalId: text("external_id"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    location: text("location").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    allDay: boolean("all_day").notNull().default(false),
    timezone: text("timezone").notNull().default("Asia/Seoul"),
    rrule: text("rrule"),
    exdatesJson: jsonb("exdates_json").$type<string[]>().notNull().default([]),
    colorToken: text("color_token").$type<
      "primary" | "info" | "warning" | "success" | "danger" | "neutral" | null
    >(),
    visibility: text("visibility")
      .notNull()
      .default("default")
      .$type<"default" | "public" | "private">(),
    sourceAppSlug: text("source_app_slug"),
    deepLinkPath: text("deep_link_path"),
    targetUserIdsJson: jsonb("target_user_ids_json").$type<string[]>().notNull().default([]),
    targetTeamIdsJson: jsonb("target_team_ids_json").$type<string[]>().notNull().default([]),
    isReadOnly: boolean("is_read_only").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_calendar_events_cal_external")
      .on(t.calendarId, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    index("idx_calendar_events_calendar_range")
      .on(t.calendarId, t.startsAt, t.endsAt)
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_calendar_events_rrule")
      .on(t.calendarId, t.startsAt)
      .where(sql`${t.rrule} IS NOT NULL AND ${t.deletedAt} IS NULL`),
  ],
);

export const calendarEventAttendees = pgTable(
  "calendar_event_attendees",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => calendarEvents.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status")
      .notNull()
      .default("needs_action")
      .$type<"accepted" | "declined" | "tentative" | "needs_action">(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index("idx_calendar_event_attendees_user").on(t.userId),
  ],
);

export const calendarLayerPrefs = pgTable(
  "calendar_layer_prefs",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    layerKey: text("layer_key").notNull(),
    visible: boolean("visible").notNull().default(true),
    colorToken: text("color_token").$type<
      "primary" | "info" | "warning" | "success" | "danger" | "neutral" | null
    >(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.layerKey] })],
);

export const schema = {
  users,
  userSessions,
  personalAccessTokens,
  projects,
  projectMembers,
  userInvitations,
  roles,
  userRoles,
  teams,
  teamMembers,
  authOtps,
  oauthClients,
  oauthGrants,
  oauthTokens,
  ontologyEntities,
  ontologyRelations,
  ontologyRevisions,
  kbEntityTypes,
  kbRelationTypes,
  kbConstraints,
  kbProposals,
  gitConnections,
  gitConnectionRepos,
  feedSources,
  catalogItems,
  catalogSkillFiles,
  catalogEntityRefs,
  catalogBundleMembers,
  catalogItemRevisions,
  projectContextBindings,
  catalogProposals,
  pluginSkills,
  pluginSkillFiles,
  pluginMcpServers,
  appManifests,
  appInstallations,
  userAppFavorites,
  userPluginSidebarPrefs,
  mcpAuditLogs,
  feedPosts,
  feedReactions,
  llmProviders,
  assistantProfiles,
  assistantEquipments,
  assistantMemories,
  assistantThreads,
  assistantMessages,
  assistantApprovals,
  workspaceBranding,
  workspaceSmtpSettings,
  workspaceStorageSettings,
  userPreferences,
  notifications,
  workspacePushConfig,
  pushSubscriptions,
  storageBlobs,
  storageBlobVariants,
  storageAttachments,
  appFiles,
  auditLogs,
  chatRooms,
  chatRoomMembers,
  chatMessages,
  chatAttachments,
  chatMessageReactions,
  chatBotRuns,
  chatApprovals,
  botSchedules,
  chatMessageBookmarks,
  workspaceMessagingPolicy,
  calendars,
  calendarEvents,
  calendarEventAttendees,
  calendarLayerPrefs,
};

export type DenSchema = typeof schema;
