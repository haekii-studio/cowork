import type { Project } from "./project";

export interface ProjectRepository {
  findById(id: string): Promise<Project | null>;
  findBySlug(slug: string): Promise<Project | null>;
  save(project: Project): Promise<void>;
  addMember(
    projectId: string,
    userId: string,
    role: "maintainer" | "member" | "viewer",
  ): Promise<void>;
  hasMember(projectId: string, userId: string): Promise<boolean>;
  countMembers(projectId: string): Promise<number>;
  listMemberProjectIds(userId: string): Promise<string[]>;
  listProjectIdsWithMembers(): Promise<string[]>;
}

export const PROJECT_REPOSITORY_TOKEN = Symbol("PROJECT_REPOSITORY");
