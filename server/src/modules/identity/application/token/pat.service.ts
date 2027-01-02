import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  ALL_PERMISSION_KEYS,
  derivePrimarySystemRole,
  type PermissionKey,
} from "../../domain/role/permission-key";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../../domain/role/role.repository";
import { PAT_REPOSITORY_TOKEN, type PatRepository } from "../../domain/token/pat.repository";
import { PersonalAccessToken } from "../../domain/token/personal-access-token";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type { AuthPrincipal } from "../../identity.facade";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type { IssuedPatView, PatView } from "../identity.views";
import type { CreatePatRequest } from "./pat.requests";

@Injectable()
export class PatService {
  // 매 요청 쓰기 트랜잭션을 피하기 위해 last_used_at 갱신을 5분 단위로 제한합니다.
  static readonly LAST_USED_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

  constructor(
    @Inject(PAT_REPOSITORY_TOKEN) private readonly patRepo: PatRepository,
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(ROLE_REPOSITORY_TOKEN) private readonly roleRepo: RoleRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  listMyTokens(userId: string): Promise<PatView[]> {
    return this.tx.inReadTx(() => this.identityQuery.listPatsByUser(userId));
  }

  async createToken(principal: AuthPrincipal, input: CreatePatRequest): Promise<IssuedPatView> {
    return this.tx.inWriteTx(async () => {
      const now = this.clock.now();
      const { rawToken, tokenPrefix, tokenHash } = PersonalAccessToken.generateRawToken();
      const expiresAt =
        input.expiresInDays && input.expiresInDays > 0
          ? new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000)
          : null;

      const pat = PersonalAccessToken.create({
        id: crypto.randomUUID(),
        userId: principal.userId,
        name: input.name,
        tokenPrefix,
        tokenHash,
        scopes:
          input.scopes && input.scopes.length > 0
            ? input.scopes
            : PersonalAccessToken.DEFAULT_SCOPES,
        allowedProjectIds: input.allowedProjectIds ?? null,
        expiresAt,
        now,
      });

      await this.patRepo.save(pat);

      return {
        rawToken,
        token: {
          id: pat.id,
          name: pat.name,
          tokenPrefix: pat.tokenPrefix,
          scopes: [...pat.scopes],
          allowedProjectIds: pat.allowedProjectIds ? [...pat.allowedProjectIds] : null,
          expiresAt: pat.expiresAt?.toISOString() ?? null,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: pat.createdAt.toISOString(),
        },
      };
    });
  }

  async revokeToken(principal: AuthPrincipal, tokenId: string): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const token = await this.patRepo.findById(tokenId);
      if (!token) {
        throw new BusinessException(CommonErrorCode.NOT_FOUND, "토큰을 찾을 수 없습니다.");
      }
      if (token.userId !== principal.userId && principal.role !== "owner") {
        throw new BusinessException(CommonErrorCode.FORBIDDEN);
      }
      if (token.revokedAt) {
        return;
      }
      token.revoke(this.clock.now());
      await this.patRepo.save(token);
    });
  }

  async authenticatePat(rawToken: string): Promise<AuthPrincipal | null> {
    if (
      !rawToken.startsWith("fellow_pat_") &&
      !rawToken.startsWith("cowork_pat_") &&
      !rawToken.startsWith("den_pat_")
    ) {
      return null;
    }
    const tokenHash = PersonalAccessToken.hash(rawToken);
    const now = this.clock.now();

    const matched = await this.tx.inReadTx(async () => {
      const token = await this.patRepo.findByTokenHash(tokenHash);
      if (!token || !token.isUsableAt(now)) {
        return null;
      }
      const user = await this.userRepo.findById(token.userId);
      if (!user || !user.isActive) {
        return null;
      }
      const roles = await this.roleRepo.listRolesByUserId(user.id);
      return { token, user, roles };
    });

    if (!matched) {
      return null;
    }

    const lastUsedMs = matched.token.lastUsedAt?.getTime() ?? null;
    if (lastUsedMs === null || now.getTime() - lastUsedMs >= PatService.LAST_USED_TOUCH_INTERVAL_MS) {
      await this.tx.inWriteTx(() => this.patRepo.touchLastUsedAt(matched.token.id, now));
    }

    const primaryRole =
      matched.roles.length > 0
        ? derivePrimarySystemRole(matched.roles.filter((r) => r.isSystem).map((r) => r.slug))
        : matched.user.role;
    const permSet = new Set<PermissionKey>();
    if (primaryRole === "owner") {
      for (const key of ALL_PERMISSION_KEYS) permSet.add(key);
    } else {
      for (const role of matched.roles) {
        for (const key of role.permissions) permSet.add(key);
      }
    }

    return {
      userId: matched.user.id,
      email: matched.user.email,
      displayName: matched.user.displayName,
      title: matched.user.title,
      role: primaryRole,
      roleIds: matched.roles.map((r) => r.id),
      roleSlugs: matched.roles.map((r) => r.slug),
      permissions: Array.from(permSet),
      authType: "pat",
      patId: matched.token.id,
      scopes: [...matched.token.scopes],
      allowedProjectIds: matched.token.allowedProjectIds
        ? [...matched.token.allowedProjectIds]
        : null,
    };
  }
}
