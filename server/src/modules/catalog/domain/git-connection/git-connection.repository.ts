import type { GitConnection } from "./git-connection";
import type { GitConnectionRepo } from "./git-connection-repo";

export interface GitConnectionRepository {
  findById(id: string): Promise<GitConnection | null>;
  listAll(): Promise<GitConnection[]>;
  save(connection: GitConnection): Promise<void>;
  listReposByConnectionId(connectionId: string): Promise<GitConnectionRepo[]>;
  listAllEnabledRepos(): Promise<Array<{ connection: GitConnection; repo: GitConnectionRepo }>>;
  findRepoById(repoId: string): Promise<GitConnectionRepo | null>;
  findRepoByFullName(connectionId: string, repoFullName: string): Promise<GitConnectionRepo | null>;
  saveRepo(repo: GitConnectionRepo): Promise<void>;
  deleteRepo(repoId: string): Promise<boolean>;
}

export const GIT_CONNECTION_REPOSITORY_TOKEN = Symbol("GIT_CONNECTION_REPOSITORY");
