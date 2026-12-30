import type { SkillFileInput } from "./catalog-item.repository";
import type { PluginMcpServer } from "./plugin-mcp-server";
import type { PluginSkill, PluginSkillFile } from "./plugin-skill";

export interface PluginPackageRepository {
  listSkillsByPluginItemId(pluginItemId: string): Promise<PluginSkill[]>;
  listSkillsByPluginItemIds(
    pluginItemIds: ReadonlyArray<string>,
  ): Promise<Map<string, PluginSkill[]>>;
  findSkill(pluginItemId: string, slug: string): Promise<PluginSkill | null>;
  findSkillBySlug(slug: string): Promise<PluginSkill | null>;
  saveSkill(skill: PluginSkill): Promise<void>;
  deleteSkill(pluginItemId: string, slug: string): Promise<boolean>;

  listSkillFiles(pluginSkillId: string): Promise<PluginSkillFile[]>;
  countSkillFilesBySkillIds(skillIds: ReadonlyArray<string>): Promise<Map<string, number>>;
  findSkillFile(pluginSkillId: string, relPath: string): Promise<PluginSkillFile | null>;
  replaceSkillFiles(
    pluginSkillId: string,
    files: ReadonlyArray<SkillFileInput>,
    now: Date,
  ): Promise<void>;
  upsertSkillFile(pluginSkillId: string, file: SkillFileInput, now: Date): Promise<void>;
  deleteSkillFile(pluginSkillId: string, relPath: string): Promise<boolean>;

  listMcpServersByPluginItemId(pluginItemId: string): Promise<PluginMcpServer[]>;
  listMcpServersByPluginItemIds(
    pluginItemIds: ReadonlyArray<string>,
  ): Promise<Map<string, PluginMcpServer[]>>;
  findMcpServer(pluginItemId: string, serverKey: string): Promise<PluginMcpServer | null>;
  saveMcpServer(server: PluginMcpServer): Promise<void>;
  deleteMcpServer(pluginItemId: string, serverKey: string): Promise<boolean>;
}

export const PLUGIN_PACKAGE_REPOSITORY_TOKEN = Symbol("PLUGIN_PACKAGE_REPOSITORY");
