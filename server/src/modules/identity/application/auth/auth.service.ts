import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { PASSWORD_HASHER_TOKEN, type PasswordHasher } from "../../domain/password-hasher";
import { PersonalAccessToken } from "../../domain/token/personal-access-token";
import { User } from "../../domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { IdentityErrorCode } from "../identity.error-code";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type { UserView } from "../identity.views";
import type { CreateUserRequest } from "./auth.requests";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(PASSWORD_HASHER_TOKEN) private readonly passwordHasher: PasswordHasher,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(HmacSessionSigner) private readonly sessionSigner: HmacSessionSigner,
  ) {}

  async bootstrapInitialOwnerIfEmpty(params: {
    email?: string;
    password?: string;
    displayName: string;
  }): Promise<boolean> {
    if (!params.email || !params.password) {
      return false;
    }
    return this.tx.inWriteTx(async () => {
      const existingCount = await this.userRepo.countActive();
      if (existingCount > 0) {
        return false;
      }
      const owner = User.create({
        id: crypto.randomUUID(),
        email: params.email!,
        displayName: params.displayName,
        passwordHash: this.passwordHasher.hash(params.password!),
        role: "owner",
        now: this.clock.now(),
      });
      await this.userRepo.save(owner);
      this.logger.log(`초기 Owner 계정을 생성했습니다: ${owner.email}`);
      return true;
    });
  }

  async login(email: string, password: string): Promise<{ sessionToken: string; user: UserView }> {
    const user = await this.tx.inReadTx(() => this.userRepo.findByEmail(email));
    if (!user || !user.isActive || !this.passwordHasher.verify(password, user.passwordHash)) {
      throw new BusinessException(IdentityErrorCode.INVALID_CREDENTIALS);
    }

    const sessionToken = this.sessionSigner.sign(user.id, this.clock.now());
    return { sessionToken, user: this.toView(user) };
  }

  async authenticateSession(sessionToken: string): Promise<AuthPrincipal | null> {
    const payload = this.sessionSigner.verify(sessionToken, this.clock.now());
    if (!payload) return null;

    const user = await this.tx.inReadTx(() => this.userRepo.findById(payload.uid));
    if (!user || !user.isActive) return null;

    return {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      authType: "session",
      scopes: [...PersonalAccessToken.ALL_SCOPES],
      allowedProjectIds: null,
    };
  }

  listUsers(): Promise<UserView[]> {
    return this.tx.inReadTx(() => this.identityQuery.listUsers());
  }

  async createUser(input: CreateUserRequest): Promise<UserView> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.userRepo.findByEmail(input.email);
      if (existing) {
        throw new BusinessException(IdentityErrorCode.USER_ALREADY_EXISTS);
      }
      const user = User.create({
        id: crypto.randomUUID(),
        email: input.email,
        displayName: input.displayName,
        passwordHash: this.passwordHasher.hash(input.password),
        role: input.role,
        now: this.clock.now(),
      });
      await this.userRepo.save(user);
      return this.toView(user);
    });
  }

  async getMe(principal: AuthPrincipal): Promise<UserView> {
    const user = await this.tx.inReadTx(() => this.userRepo.findById(principal.userId));
    if (!user) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    return this.toView(user);
  }

  private toView(user: User): UserView {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
