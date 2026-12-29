import { Global, Module } from "@nestjs/common";
import { RateLimitGuard } from "../../shared/web";
import { AuthController } from "./application/auth/auth.controller";
import { AuthService } from "./application/auth/auth.service";
import { IdentityFacadeImpl } from "./application/identity.facade.impl";
import { IDENTITY_QUERY_TOKEN } from "./application/identity.query";
import { InvitationController } from "./application/invitation/invitation.controller";
import { InvitationService } from "./application/invitation/invitation.service";
import { OAuthScopeGuard } from "./application/oauth-scope.guard";
import { OAuthProtocolController } from "./application/oauth/oauth-protocol.controller";
import { OAuthController } from "./application/oauth/oauth.controller";
import { OAuthService } from "./application/oauth/oauth.service";
import { FoundationOrgController } from "./application/org/foundation-org.controller";
import { UserPreferencesController } from "./application/preferences/user-preferences.controller";
import { UserPreferencesService } from "./application/preferences/user-preferences.service";
import { ProjectController } from "./application/project/project.controller";
import { ProjectService } from "./application/project/project.service";
import { RoleController } from "./application/role/role.controller";
import { RoleService } from "./application/role/role.service";
import { AuthGuard } from "./application/session.guard";
import { TeamController } from "./application/team/team.controller";
import { TeamService } from "./application/team/team.service";
import { PatController } from "./application/token/pat.controller";
import { PatService } from "./application/token/pat.service";
import { USER_INVITATION_REPOSITORY_TOKEN } from "./domain/invitation/user-invitation.repository";
import { OAUTH_REPOSITORY_TOKEN } from "./domain/oauth/oauth.repository";
import { AUTH_OTP_REPOSITORY_TOKEN } from "./domain/otp/auth-otp.repository";
import { PASSWORD_HASHER_TOKEN } from "./domain/password-hasher";
import { PROJECT_REPOSITORY_TOKEN } from "./domain/project/project.repository";
import { USER_PREFERENCES_REPOSITORY_TOKEN } from "./domain/preferences/user-preferences.repository";
import { ROLE_REPOSITORY_TOKEN } from "./domain/role/role.repository";
import { USER_SESSION_REPOSITORY_TOKEN } from "./domain/session/user-session.repository";
import { TEAM_REPOSITORY_TOKEN } from "./domain/team/team.repository";
import { PAT_REPOSITORY_TOKEN } from "./domain/token/pat.repository";
import { USER_REPOSITORY_TOKEN } from "./domain/user/user.repository";
import { IDENTITY_FACADE_TOKEN, USER_ONBOARDING_REGISTRY_TOKEN } from "./identity.facade";
import { UserOnboardingRegistry } from "./user-onboarding.registry";
import { BootstrapOwnerRunner } from "./infrastructure/bootstrap-owner.runner";
import { DrizzleAuthOtpRepository } from "./infrastructure/drizzle-auth-otp.repository";
import { DrizzleIdentityQuery } from "./infrastructure/drizzle-identity.query";
import { DrizzleOAuthRepository } from "./infrastructure/drizzle-oauth.repository";
import { DrizzlePatRepository } from "./infrastructure/drizzle-pat.repository";
import { DrizzleProjectRepository } from "./infrastructure/drizzle-project.repository";
import { DrizzleUserPreferencesRepository } from "./infrastructure/drizzle-user-preferences.repository";
import { DrizzleRoleRepository } from "./infrastructure/drizzle-role.repository";
import { DrizzleTeamRepository } from "./infrastructure/drizzle-team.repository";
import { DrizzleUserInvitationRepository } from "./infrastructure/drizzle-user-invitation.repository";
import { DrizzleUserRepository } from "./infrastructure/drizzle-user.repository";
import { DrizzleUserSessionRepository } from "./infrastructure/drizzle-user-session.repository";
import { HmacSessionSigner } from "./infrastructure/hmac-session-signer";
import { InMemoryWsTicketStore } from "./infrastructure/in-memory-ws-ticket.store";
import { ScryptPasswordHasher } from "./infrastructure/scrypt-password-hasher";

@Global()
@Module({
  controllers: [
    AuthController,
    UserPreferencesController,
    InvitationController,
    RoleController,
    TeamController,
    FoundationOrgController,
    OAuthController,
    OAuthProtocolController,
    PatController,
    ProjectController,
  ],
  providers: [
    { provide: PASSWORD_HASHER_TOKEN, useClass: ScryptPasswordHasher },
    HmacSessionSigner,
    InMemoryWsTicketStore,
    { provide: USER_REPOSITORY_TOKEN, useClass: DrizzleUserRepository },
    { provide: USER_SESSION_REPOSITORY_TOKEN, useClass: DrizzleUserSessionRepository },
    { provide: USER_INVITATION_REPOSITORY_TOKEN, useClass: DrizzleUserInvitationRepository },
    { provide: ROLE_REPOSITORY_TOKEN, useClass: DrizzleRoleRepository },
    { provide: TEAM_REPOSITORY_TOKEN, useClass: DrizzleTeamRepository },
    { provide: AUTH_OTP_REPOSITORY_TOKEN, useClass: DrizzleAuthOtpRepository },
    { provide: OAUTH_REPOSITORY_TOKEN, useClass: DrizzleOAuthRepository },
    { provide: PAT_REPOSITORY_TOKEN, useClass: DrizzlePatRepository },
    { provide: PROJECT_REPOSITORY_TOKEN, useClass: DrizzleProjectRepository },
    { provide: USER_PREFERENCES_REPOSITORY_TOKEN, useClass: DrizzleUserPreferencesRepository },
    { provide: IDENTITY_QUERY_TOKEN, useClass: DrizzleIdentityQuery },
    AuthService,
    UserPreferencesService,
    InvitationService,
    RoleService,
    TeamService,
    OAuthService,
    PatService,
    ProjectService,
    { provide: IDENTITY_FACADE_TOKEN, useClass: IdentityFacadeImpl },
    { provide: USER_ONBOARDING_REGISTRY_TOKEN, useClass: UserOnboardingRegistry },
    AuthGuard,
    OAuthScopeGuard,
    RateLimitGuard,
    BootstrapOwnerRunner,
  ],
  exports: [IDENTITY_FACADE_TOKEN, USER_ONBOARDING_REGISTRY_TOKEN, AuthGuard, OAuthScopeGuard],
})
export class IdentityModule {}
