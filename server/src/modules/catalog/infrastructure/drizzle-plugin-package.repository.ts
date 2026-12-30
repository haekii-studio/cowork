import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  catalogItems,
  pluginMcpServers,
  pluginSkillFiles,
  pluginSkills,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { SkillFileInput } from "../domain/item/catalog-item.repository";
import { PluginMcpServer } from "../domain/item/plugin-mcp-server";
import type { PluginPackageRepository } from "../domain/item/plugin-package.repository";
import { PluginSkill, type PluginSkillFile } from "../domain/item/plugin-skill";

/**
 * 단일 패키지 플러그인(plugin_skills · plugin_skill_files · plugin_mcp_servers)의
 * Drizzle 기반 영속화 어댑터입니다. 모든 쿼리는 현재 TxManager 컨텍스트를 통해 실행합니다.
 */
@Injectable()
export class DrizzlePluginPackageRepository implements PluginPackageRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listSkillsByPluginItemId(pluginItemId: string): Promise<PluginSkill[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(pluginSkills)
      .where(eq(pluginSkills.pluginItemId, pluginItemId))
      .orderBy(asc(pluginSkills.sortOrder), asc(pluginSkills.slug));
    return rows.map((row) => DrizzlePluginPackageRepository.toSkill(row));
  }

  async listSkillsByPluginItemIds(
    pluginItemIds: ReadonlyArray<string>,
  ): Promise<Map<string, PluginSkill[]>> {
    const unique = [...new Set(pluginItemIds.filter(Boolean))];
    const map = new Map<string, PluginSkill[]>();
    if (unique.length === 0) return map;

    const rows = await this.tx
      .current()
      .select()
      .from(pluginSkills)
      .where(inArray(pluginSkills.pluginItemId, unique))
      .orderBy(asc(pluginSkills.sortOrder), asc(pluginSkills.slug));

    for (const row of rows) {
      const list = map.get(row.pluginItemId) ?? [];
      list.push(DrizzlePluginPackageRepository.toSkill(row));
      map.set(row.pluginItemId, list);
    }
    return map;
  }

  async findSkill(pluginItemId: string, slug: string): Promise<PluginSkill | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(pluginSkills)
      .where(and(eq(pluginSkills.pluginItemId, pluginItemId), eq(pluginSkills.slug, normalizedSlug)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzlePluginPackageRepository.toSkill(row) : null;
  }

  async findSkillBySlug(slug: string): Promise<PluginSkill | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) return null;
    const rows = await this.tx
      .current()
      .select({ skill: pluginSkills })
      .from(pluginSkills)
      .innerJoin(catalogItems, eq(pluginSkills.pluginItemId, catalogItems.id))
      .where(and(eq(pluginSkills.slug, normalizedSlug), isNull(catalogItems.deletedAt)))
      .orderBy(
        sql`CASE WHEN ${catalogItems.itemType} IN ('bundle', 'app') THEN 0 ELSE 1 END`,
        asc(pluginSkills.sortOrder),
        asc(pluginSkills.createdAt),
      )
      .limit(1);
    const row = rows[0]?.skill;
    return row ? DrizzlePluginPackageRepository.toSkill(row) : null;
  }

  async saveSkill(skill: PluginSkill): Promise<void> {
    await this.tx
      .current()
      .insert(pluginSkills)
      .values({
        id: skill.id,
        pluginItemId: skill.pluginItemId,
        slug: skill.slug,
        title: skill.title,
        description: skill.description,
        runtime: skill.runtime,
        requiresJson: [...skill.requires],
        deliveryHint: skill.deliveryHint,
        contentBody: skill.contentBody,
        contentHash: skill.contentHash,
        descriptionTokenEstimate: skill.descriptionTokenEstimate,
        bodyTokenEstimate: skill.bodyTokenEstimate,
        sortOrder: skill.sortOrder,
        createdAt: skill.createdAt,
        updatedAt: skill.updatedAt,
      })
      .onConflictDoUpdate({
        target: [pluginSkills.pluginItemId, pluginSkills.slug],
        set: {
          title: skill.title,
          description: skill.description,
          runtime: skill.runtime,
          requiresJson: [...skill.requires],
          deliveryHint: skill.deliveryHint,
          contentBody: skill.contentBody,
          contentHash: skill.contentHash,
          descriptionTokenEstimate: skill.descriptionTokenEstimate,
          bodyTokenEstimate: skill.bodyTokenEstimate,
          sortOrder: skill.sortOrder,
          updatedAt: skill.updatedAt,
        },
      });
  }

  async deleteSkill(pluginItemId: string, slug: string): Promise<boolean> {
    const normalizedSlug = slug.trim().toLowerCase();
    const deleted = await this.tx
      .current()
      .delete(pluginSkills)
      .where(and(eq(pluginSkills.pluginItemId, pluginItemId), eq(pluginSkills.slug, normalizedSlug)))
      .returning({ id: pluginSkills.id });
    return deleted.length > 0;
  }

  async listSkillFiles(pluginSkillId: string): Promise<PluginSkillFile[]> {
    return this.tx
      .current()
      .select()
      .from(pluginSkillFiles)
      .where(eq(pluginSkillFiles.pluginSkillId, pluginSkillId))
      .orderBy(asc(pluginSkillFiles.relPath));
  }

  async countSkillFilesBySkillIds(skillIds: ReadonlyArray<string>): Promise<Map<string, number>> {
    const unique = [...new Set(skillIds.filter(Boolean))];
    const map = new Map<string, number>();
    if (unique.length === 0) return map;

    const rows = await this.tx
      .current()
      .select({
        pluginSkillId: pluginSkillFiles.pluginSkillId,
        fileCount: sql<number>`count(*)::int`,
      })
      .from(pluginSkillFiles)
      .where(inArray(pluginSkillFiles.pluginSkillId, unique))
      .groupBy(pluginSkillFiles.pluginSkillId);

    for (const row of rows) {
      map.set(row.pluginSkillId, row.fileCount);
    }
    return map;
  }

  async findSkillFile(pluginSkillId: string, relPath: string): Promise<PluginSkillFile | null> {
    const normalizedPath = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const rows = await this.tx
      .current()
      .select()
      .from(pluginSkillFiles)
      .where(
        and(
          eq(pluginSkillFiles.pluginSkillId, pluginSkillId),
          eq(pluginSkillFiles.relPath, normalizedPath),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async replaceSkillFiles(
    pluginSkillId: string,
    files: ReadonlyArray<SkillFileInput>,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .delete(pluginSkillFiles)
      .where(eq(pluginSkillFiles.pluginSkillId, pluginSkillId));

    if (files.length === 0) return;

    await this.tx.current().insert(pluginSkillFiles).values(
      files.map((f) => ({
        id: crypto.randomUUID(),
        pluginSkillId,
        relPath: f.relPath,
        content: f.content,
        contentHash: f.contentHash,
        blobSha256: f.blobSha256,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        isBinary: f.isBinary,
        executable: f.executable,
        lineCount: f.lineCount,
        updatedAt: now,
      })),
    );
  }

  async upsertSkillFile(pluginSkillId: string, file: SkillFileInput, now: Date): Promise<void> {
    await this.tx
      .current()
      .insert(pluginSkillFiles)
      .values({
        id: crypto.randomUUID(),
        pluginSkillId,
        relPath: file.relPath,
        content: file.content,
        contentHash: file.contentHash,
        blobSha256: file.blobSha256,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        isBinary: file.isBinary,
        executable: file.executable,
        lineCount: file.lineCount,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [pluginSkillFiles.pluginSkillId, pluginSkillFiles.relPath],
        set: {
          content: file.content,
          contentHash: file.contentHash,
          blobSha256: file.blobSha256,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          isBinary: file.isBinary,
          executable: file.executable,
          lineCount: file.lineCount,
          updatedAt: now,
        },
      });
  }

  async deleteSkillFile(pluginSkillId: string, relPath: string): Promise<boolean> {
    const normalizedPath = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const deleted = await this.tx
      .current()
      .delete(pluginSkillFiles)
      .where(
        and(
          eq(pluginSkillFiles.pluginSkillId, pluginSkillId),
          eq(pluginSkillFiles.relPath, normalizedPath),
        ),
      )
      .returning({ id: pluginSkillFiles.id });
    return deleted.length > 0;
  }

  async listMcpServersByPluginItemId(pluginItemId: string): Promise<PluginMcpServer[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(pluginMcpServers)
      .where(eq(pluginMcpServers.pluginItemId, pluginItemId))
      .orderBy(asc(pluginMcpServers.serverKey));
    return rows.map((row) => DrizzlePluginPackageRepository.toMcpServer(row));
  }

  async listMcpServersByPluginItemIds(
    pluginItemIds: ReadonlyArray<string>,
  ): Promise<Map<string, PluginMcpServer[]>> {
    const unique = [...new Set(pluginItemIds.filter(Boolean))];
    const map = new Map<string, PluginMcpServer[]>();
    if (unique.length === 0) return map;

    const rows = await this.tx
      .current()
      .select()
      .from(pluginMcpServers)
      .where(inArray(pluginMcpServers.pluginItemId, unique))
      .orderBy(asc(pluginMcpServers.serverKey));

    for (const row of rows) {
      const list = map.get(row.pluginItemId) ?? [];
      list.push(DrizzlePluginPackageRepository.toMcpServer(row));
      map.set(row.pluginItemId, list);
    }
    return map;
  }

  async findMcpServer(pluginItemId: string, serverKey: string): Promise<PluginMcpServer | null> {
    const normalizedKey = serverKey.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(pluginMcpServers)
      .where(
        and(
          eq(pluginMcpServers.pluginItemId, pluginItemId),
          eq(pluginMcpServers.serverKey, normalizedKey),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzlePluginPackageRepository.toMcpServer(row) : null;
  }

  async saveMcpServer(server: PluginMcpServer): Promise<void> {
    const headersJson = { ...server.headers };
    const cachedToolsJson = server.cachedTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      tokenEstimate: tool.tokenEstimate,
    }));

    await this.tx
      .current()
      .insert(pluginMcpServers)
      .values({
        id: server.id,
        pluginItemId: server.pluginItemId,
        serverKey: server.serverKey,
        title: server.title,
        transport: server.transport,
        mcpUrl: server.mcpUrl,
        headersJson,
        cachedToolCount: server.cachedToolCount,
        cachedToolsTokenEstimate: server.cachedToolsTokenEstimate,
        cachedToolsJson,
        toolsSyncedAt: server.toolsSyncedAt,
        createdAt: server.createdAt,
        updatedAt: server.updatedAt,
      })
      .onConflictDoUpdate({
        target: [pluginMcpServers.pluginItemId, pluginMcpServers.serverKey],
        set: {
          title: server.title,
          transport: server.transport,
          mcpUrl: server.mcpUrl,
          headersJson,
          cachedToolCount: server.cachedToolCount,
          cachedToolsTokenEstimate: server.cachedToolsTokenEstimate,
          cachedToolsJson,
          toolsSyncedAt: server.toolsSyncedAt,
          updatedAt: server.updatedAt,
        },
      });
  }

  async deleteMcpServer(pluginItemId: string, serverKey: string): Promise<boolean> {
    const normalizedKey = serverKey.trim().toLowerCase();
    const deleted = await this.tx
      .current()
      .delete(pluginMcpServers)
      .where(
        and(
          eq(pluginMcpServers.pluginItemId, pluginItemId),
          eq(pluginMcpServers.serverKey, normalizedKey),
        ),
      )
      .returning({ id: pluginMcpServers.id });
    return deleted.length > 0;
  }

  private static toSkill(row: typeof pluginSkills.$inferSelect): PluginSkill {
    return PluginSkill.reconstitute({
      id: row.id,
      pluginItemId: row.pluginItemId,
      slug: row.slug,
      title: row.title,
      description: row.description,
      runtime: row.runtime,
      requires: Array.isArray(row.requiresJson) ? row.requiresJson : [],
      deliveryHint: row.deliveryHint,
      contentBody: row.contentBody,
      contentHash: row.contentHash,
      descriptionTokenEstimate: row.descriptionTokenEstimate,
      bodyTokenEstimate: row.bodyTokenEstimate,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private static toMcpServer(row: typeof pluginMcpServers.$inferSelect): PluginMcpServer {
    return PluginMcpServer.reconstitute({
      id: row.id,
      pluginItemId: row.pluginItemId,
      serverKey: row.serverKey,
      title: row.title,
      transport: row.transport,
      mcpUrl: row.mcpUrl,
      headers: row.headersJson ?? {},
      cachedToolCount: row.cachedToolCount,
      cachedToolsTokenEstimate: row.cachedToolsTokenEstimate,
      cachedTools: Array.isArray(row.cachedToolsJson) ? row.cachedToolsJson : [],
      toolsSyncedAt: row.toolsSyncedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
