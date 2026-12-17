import { Global, Module } from "@nestjs/common";
import { AuthController } from "./application/auth/auth.controller";
import { AuthService } from "./application/auth/auth.service";
import { IdentityFacadeImpl } from "./application/identity.facade.impl";
import { IDENTITY_QUERY_TOKEN } from "./application/identity.query";
import { ProjectController } from "./application/project/project.controller";
import { ProjectService } from "./application/project/project.service";
import { AuthGuard } from "./application/session.guard";
import { PatController } from "./application/token/pat.controller";
import { PatService } from "./application/token/pat.service";
import { PASSWORD_HASHER_TOKEN } from "./domain/password-hasher";
import { PROJECT_REPOSITORY_TOKEN } from "./domain/project/project.repository";
import { PAT_REPOSITORY_TOKEN } from "./domain/token/pat.repository";
import { USER_REPOSITORY_TOKEN } from "./domain/user/user.repository";
import { IDENTITY_FACADE_TOKEN } from "./identity.facade";
import { BootstrapOwnerRunner } from "./infrastructure/bootstrap-owner.runner";
import { DrizzleIdentityQuery } from "./infrastructure/drizzle-identity.query";
import { DrizzlePatRepository } from "./infrastructure/drizzle-pat.repository";
import { DrizzleProjectRepository } from "./infrastructure/drizzle-project.repository";
import { DrizzleUserRepository } from "./infrastructure/drizzle-user.repository";
import { HmacSessionSigner } from "./infrastructure/hmac-session-signer";
import { ScryptPasswordHasher } from "./infrastructure/scrypt-password-hasher";

@Global()
@Module({
  controllers: [AuthController, PatController, ProjectController],
  providers: [
    { provide: PASSWORD_HASHER_TOKEN, useClass: ScryptPasswordHasher },
    HmacSessionSigner,
    { provide: USER_REPOSITORY_TOKEN, useClass: DrizzleUserRepository },
    { provide: PAT_REPOSITORY_TOKEN, useClass: DrizzlePatRepository },
    { provide: PROJECT_REPOSITORY_TOKEN, useClass: DrizzleProjectRepository },
    { provide: IDENTITY_QUERY_TOKEN, useClass: DrizzleIdentityQuery },
    AuthService,
    PatService,
    ProjectService,
    { provide: IDENTITY_FACADE_TOKEN, useClass: IdentityFacadeImpl },
    AuthGuard,
    BootstrapOwnerRunner,
  ],
  exports: [IDENTITY_FACADE_TOKEN, AuthGuard],
})
export class IdentityModule {}
