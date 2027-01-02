import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { getCurrentTraceId } from "../../../shared/web/trace-id.context";
import {
  IDENTITY_FACADE_TOKEN,
  MCP_OAUTH_SCOPES,
  type AuthPrincipal,
  type IdentityFacade,
  type PatScope,
  type ProjectAccessContext,
} from "../../identity";
import {
  MCP_AUDIT_REPOSITORY_TOKEN,
  type McpAuditRepository,
} from "./mcp-audit.repository";
import type { McpAuditLogView, McpAuditStatus, McpGuardMode } from "./mcp.views";

@Injectable()
export class McpGuardService {
  private static readonly ALLOWED_OAUTH_SCOPES = new Set<string>(MCP_OAUTH_SCOPES);
  private readonly logger = new Logger(McpGuardService.name);

  constructor(
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(MCP_AUDIT_REPOSITORY_TOKEN) private readonly auditRepo: McpAuditRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async authenticateAndBindRequest(params: {
    authHeader?: string;
    queryProjectSlug?: string;
    headerProjectSlug?: string;
  }): Promise<McpRequestContext> {
    const rawToken = this.extractBearerToken(params.authHeader);
    if (!rawToken) {
      await this.safeAudit({
        userId: null,
        patId: null,
        projectSlug: params.queryProjectSlug ?? params.headerProjectSlug ?? null,
        guardMode: "rejected",
        method: "http/auth",
        targetName: null,
        status: "denied",
        latencyMs: 0,
      });
      throw new BusinessException(
        CommonErrorCode.UNAUTHORIZED,
        "Remote MCP 연결에는 유효한 Bearer PAT 또는 OAuth 2.1 액세스 토큰이 필요합니다.",
      );
    }

    let principal = await this.identity.authenticatePat(rawToken);
    if (!principal) {
      const oauth = await this.identity.verifyOAuthAccessToken(rawToken);
      if (oauth) {
        const mappedScopes: PatScope[] = [];
        for (const scope of oauth.scopes) {
          if (McpGuardService.ALLOWED_OAUTH_SCOPES.has(scope)) {
            mappedScopes.push(scope as PatScope);
          }
        }
        principal = {
          userId: oauth.userId,
          email: oauth.email,
          displayName: oauth.displayName,
          title: oauth.title,
          role: oauth.role,
          roleIds: oauth.roleIds,
          roleSlugs: oauth.roles,
          permissions: oauth.permissions,
          authType: "oauth",
          oauthClientId: oauth.clientId,
          scopes: mappedScopes,
          allowedProjectIds: oauth.allowedProjectIds ? [...oauth.allowedProjectIds] : null,
        };
      }
    }

    if (!principal || !principal.scopes.includes("mcp:read")) {
      await this.safeAudit({
        userId: principal?.userId ?? null,
        patId: principal?.patId ?? null,
        projectSlug: params.queryProjectSlug ?? params.headerProjectSlug ?? null,
        guardMode: "rejected",
        method: "http/auth",
        targetName: null,
        status: "denied",
        latencyMs: 0,
      });
      throw new BusinessException(
        CommonErrorCode.UNAUTHORIZED,
        "유효하지 않거나 mcp:read 스코프가 없는 인증 토큰입니다.",
      );
    }

    const projectSlug = (params.queryProjectSlug || params.headerProjectSlug || "").trim();
    if (!projectSlug) {
      // 전역 연결: initialize만 허용하고, 프로젝트 범위 도구·리소스 실행 시 2차 방어(폴더 표식)를 강제합니다.
      return {
        principal,
        boundProject: null,
      };
    }

    try {
      const boundProject = await this.identity.resolveAuthorizedProject({
        principal,
        projectSlug,
        guardMode: "project_query",
      });
      return {
        principal,
        boundProject,
      };
    } catch (err) {
      await this.safeAudit({
        userId: principal.userId,
        patId: principal.patId ?? null,
        projectSlug,
        guardMode: "rejected",
        method: "http/project-guard",
        targetName: projectSlug,
        status: "denied",
        latencyMs: 0,
      });
      throw err;
    }
  }

  /**
   * 도구·리소스 실행 직전 2중 격리 가드(비비밀 폴더 표식 + 서버 프로젝트 권한)를 검증합니다.
   */
  async enforceProjectGuard(
    ctx: McpRequestContext,
    override?: { project?: string },
  ): Promise<ProjectAccessContext> {
    if (ctx.boundProject && !override?.project) {
      return ctx.boundProject;
    }

    const projectSlug = (override?.project ?? ctx.boundProject?.project.slug ?? "").trim();

    if (!projectSlug) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "FELLOW_PROJECT_GUARD_REQUIRED: 전역 MCP 연결에서는 현재 저장소 루트의 .fellow-project.json 또는 .agents/context.lock.json(하위 호환 .cowork-project.json · .den-project.json)을 확인한 뒤 project 슬러그를 전달해야 합니다. 표식 파일이 없는 개인·외부 프로젝트에서는 Fellow 동기화 도구를 호출하지 마세요.",
      );
    }

    return this.identity.resolveAuthorizedProject({
      principal: ctx.principal,
      projectSlug,
      guardMode: ctx.boundProject ? ctx.boundProject.guardMode : "marker_verified",
    });
  }

  async safeAudit(entry: {
    userId: string | null;
    patId: string | null;
    projectSlug: string | null;
    guardMode: McpGuardMode;
    method: string;
    targetName: string | null;
    status: McpAuditStatus;
    latencyMs: number;
  }): Promise<void> {
    try {
      await this.tx.inWriteTx(() =>
        this.auditRepo.record({
          id: crypto.randomUUID(),
          traceId: getCurrentTraceId(),
          ...entry,
          createdAt: this.clock.now(),
        }),
      );
    } catch (err) {
      this.logger.warn(
        `MCP 감사 로그 저장을 건너뛰었습니다: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  listRecentAuditLogs(limit: number, projectSlug?: string): Promise<McpAuditLogView[]> {
    return this.tx.inReadTx(() => this.auditRepo.listRecent(limit, projectSlug));
  }

  private extractBearerToken(header?: string): string | null {
    if (!header) return null;
    if (!header.toLowerCase().startsWith("bearer ")) return null;
    const token = header.slice(7).trim();
    return token.length > 0 ? token : null;
  }
}

export interface McpRequestContext {
  principal: AuthPrincipal;
  /**
   * 1차 방어(?project=<slug> 또는 X-Fellow-Project / 하위 호환 X-Cowork-Project · X-Coop-Project · X-Den-Project)로 요청 시작 시점에 확정된 프로젝트 문맥입니다.
   * 전역 연결(?project 없음)인 경우 null이며, 프로젝트 범위 도구·리소스 호출 시 2차 방어(비비밀 폴더 표식 + 서버 권한 검증)가 강제됩니다.
   */
  boundProject: ProjectAccessContext | null;
}
