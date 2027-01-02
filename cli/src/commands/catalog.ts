import pc from "picocolors";
import {
  deployMcpServerItem,
  deployPulledSkillItem,
  upsertAgentsManagedSection,
  type DeployedMcpResult,
  type DeployedSkillResult,
} from "../adapters/deploy.js";
import { FellowCliError } from "../core/errors.js";
import {
  ALL_ADAPTER_TARGETS,
  detectProjectSlug,
  loadLockfile,
  LOCKFILE_RELATIVE_PATH,
  normalizeCanonicalKey,
  parseTargetsOption,
  resolveProjectRoot,
  saveLockfile,
  splitCanonicalKey,
  type FellowLockEntry,
} from "../core/lockfile.js";
import { printJson, resolveOutputFormat, type OutputOptionInput } from "../core/output.js";
import {
  computeLocalEntryHash,
  readLocalAssetPackage,
} from "../core/package-reader.js";
import type { DriftCheckItemRequestDto } from "../infra/http-client.js";
import { resolveAuthContext } from "./auth.js";

export interface InstallCommandOptions extends OutputOptionInput {
  project?: string;
  targets?: string;
  profile?: string;
}

export interface PullCommandOptions extends OutputOptionInput {
  project?: string;
  targets?: string;
  profile?: string;
  frozen?: boolean;
  remote?: boolean;
}

export interface DriftCommandOptions extends OutputOptionInput {
  project?: string;
  profile?: string;
}

export interface PublishCommandOptions extends OutputOptionInput {
  type?: string;
  slug?: string;
  title?: string;
  description?: string;
  version?: string;
  changelog?: string;
  visibility?: "public" | "org_private";
  audience?: "dev" | "ops" | "docs" | "all";
  runtime?: "workspace" | "assistant" | "universal";
  tags?: string;
  status?: "verified" | "inferred" | "needs-review";
  profile?: string;
}

export interface ProposeCommandOptions extends OutputOptionInput {
  key?: string;
  baseVersion?: string;
  summary: string;
  type?: string;
  slug?: string;
  profile?: string;
}

function splitTagsOption(raw?: string): string[] | undefined {
  if (!raw?.trim()) return undefined;
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function requireProjectSlug(projectRoot: string, explicitProject?: string): string {
  const slug = detectProjectSlug(projectRoot, explicitProject);
  if (!slug) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      "프로젝트 슬러그를 찾을 수 없습니다.",
      { hint: "'fellow init --project <slug>' 를 실행하거나 --project <slug> 옵션을 지정하세요." },
    );
  }
  return slug;
}

export async function runInstallCommand(
  rawKeys: string[],
  options: InstallCommandOptions,
): Promise<void> {
  const format = resolveOutputFormat(options);
  if (rawKeys.length === 0) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      "설치할 카탈로그 키를 1개 이상 지정하세요.",
      { hint: "예: fellow install skill.demo rule.backend-nestjs mcp.github" },
    );
  }

  const projectRoot = resolveProjectRoot();
  const existingLock = loadLockfile(projectRoot);
  const targets = parseTargetsOption(
    options.targets,
    existingLock?.targets ?? ALL_ADAPTER_TARGETS,
  );
  const auth = resolveAuthContext({ profile: options.profile, projectRoot });

  const parsedKeys = rawKeys.map((k) => splitCanonicalKey(k));
  const mcpKeys = parsedKeys.filter((k) => k.itemType === "mcp");
  const contextKeys = parsedKeys.filter((k) => k.itemType !== "mcp");

  const nextEntries: Record<string, FellowLockEntry> = {
    ...(existingLock?.entries ?? {}),
  };
  const deployedSkills: DeployedSkillResult[] = [];
  const deployedMcps: DeployedMcpResult[] = [];
  let fallbackAgentsBlock: string | undefined;
  let resolvedProject = existingLock?.project ?? detectProjectSlug(projectRoot, options.project) ?? undefined;

  if (contextKeys.length > 0) {
    const projectSlug = requireProjectSlug(projectRoot, options.project);
    resolvedProject = projectSlug;
    const pullRes = await auth.client.pullContext(
      projectSlug,
      contextKeys.map((k) => k.canonicalKey),
    );
    fallbackAgentsBlock = pullRes.agentsManagedBlock;

    for (const item of pullRes.items) {
      const { lockEntry, result } = await deployPulledSkillItem({
        projectRoot,
        item,
        targets,
        client: auth.client,
        previousEntry: nextEntries[item.canonicalKey],
      });
      nextEntries[item.canonicalKey] = lockEntry;
      deployedSkills.push(result);
    }
  }

  for (const mcp of mcpKeys) {
    const detail = await auth.client.getCatalogItem("mcp", mcp.slug);
    const { lockEntry, result } = deployMcpServerItem({
      projectRoot,
      item: detail,
      targets,
    });
    nextEntries[lockEntry.canonicalKey] = lockEntry;
    deployedMcps.push(result);
  }

  const agentsStatus = upsertAgentsManagedSection(
    projectRoot,
    Object.values(nextEntries),
    fallbackAgentsBlock,
  );

  const persistedServerUrl = existingLock ? existingLock.serverUrl : auth.serverUrl;
  saveLockfile(projectRoot, {
    schemaVersion: 1,
    ...(persistedServerUrl ? { serverUrl: persistedServerUrl } : {}),
    ...(resolvedProject ? { project: resolvedProject } : {}),
    targets,
    entries: nextEntries,
    updatedAt: new Date().toISOString(),
  });

  if (format === "json") {
    printJson({
      ok: true,
      project: resolvedProject ?? null,
      serverUrl: auth.serverUrl,
      targets,
      lockFile: LOCKFILE_RELATIVE_PATH,
      agentsMd: agentsStatus,
      skills: deployedSkills,
      mcps: deployedMcps,
    });
    return;
  }

  console.log(pc.green(`✓ 설치 완료 (스킬·규칙 ${deployedSkills.length}건, MCP ${deployedMcps.length}건)`));
  for (const s of deployedSkills) {
    const linkInfo = s.links.map((l) => `${l.target}(${l.linkMode})`).join(", ");
    console.log(`  - ${pc.cyan(s.canonicalKey)} v${s.version} → ${s.targetPath}${linkInfo ? ` [${linkInfo}]` : ""}`);
    if (s.cursorRulePath) {
      console.log(`    Cursor rule: ${s.cursorRulePath}`);
    }
  }
  for (const m of deployedMcps) {
    console.log(`  - ${pc.cyan(m.canonicalKey)} v${m.version} → ${m.filesUpdated.join(", ")}`);
  }
  console.log(`  AGENTS.md: ${agentsStatus} · ${LOCKFILE_RELATIVE_PATH} 갱신됨`);
}

export async function runPullCommand(options: PullCommandOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const projectRoot = resolveProjectRoot();
  const lockfile = loadLockfile(projectRoot);
  if (!lockfile) {
    throw new FellowCliError(
      "E_NOT_FOUND",
      `${LOCKFILE_RELATIVE_PATH} 파일을 찾을 수 없습니다.`,
      { hint: "'fellow init' 또는 'fellow install <key>' 를 먼저 실행하세요." },
    );
  }

  const entries = Object.values(lockfile.entries);
  if (options.frozen) {
    const driftedItems: Array<{
      canonicalKey: string;
      reason: string;
      baseHash: string;
      observedHash: string | null;
      missingFiles: string[];
      modifiedFiles: string[];
      extraFiles: string[];
    }> = [];

    for (const entry of entries) {
      const report = computeLocalEntryHash(projectRoot, entry);
      if (!report.matchesBase) {
        driftedItems.push({
          canonicalKey: entry.canonicalKey,
          reason: "local_hash_mismatch",
          baseHash: entry.baseHash,
          observedHash: report.observedHash,
          missingFiles: report.missingFiles,
          modifiedFiles: report.modifiedFiles,
          extraFiles: report.extraFiles,
        });
      }
    }

    if (options.remote) {
      const projectSlug = requireProjectSlug(projectRoot, options.project);
      const auth = resolveAuthContext({ profile: options.profile, projectRoot });
      const checkItems: DriftCheckItemRequestDto[] = entries
        .filter((e) => e.itemType !== "mcp")
        .map((e) => {
          const report = computeLocalEntryHash(projectRoot, e);
          return {
            canonicalKey: e.canonicalKey,
            version: e.version,
            baseHash: e.baseHash,
            observedHash: report.observedHash,
            mode: e.mode,
            targetPath: e.targetPath,
          };
        });
      if (checkItems.length > 0) {
        const remote = await auth.client.checkDrift(projectSlug, checkItems);
        for (const item of remote.items) {
          if (item.status === "outdated" || item.status === "drifted") {
            const already = driftedItems.some((d) => d.canonicalKey === item.canonicalKey);
            if (!already) {
              driftedItems.push({
                canonicalKey: item.canonicalKey,
                reason: `remote_${item.status}`,
                baseHash: item.baseHash,
                observedHash: item.observedHash,
                missingFiles: [],
                modifiedFiles: [],
                extraFiles: [],
              });
            }
          }
        }
      }
    }

    if (driftedItems.length > 0) {
      throw new FellowCliError(
        "E_DRIFT_DETECTED",
        `락파일 대비 드리프트가 ${driftedItems.length}건 감지되었습니다.`,
        {
          hint: "변경 사항을 복원하려면 'fellow pull' 을 실행하고, 표준으로 반영하려면 'fellow propose' 를 사용하세요.",
          details: { driftedItems },
        },
      );
    }

    if (format === "json") {
      printJson({
        ok: true,
        mode: "frozen",
        checked: entries.length,
        drifted: 0,
      });
      return;
    }

    console.log(pc.green(`✓ 무결성 검증 통과 (${entries.length}건, 드리프트 없음)`));
    return;
  }

  const targets = parseTargetsOption(options.targets, lockfile.targets);
  const auth = resolveAuthContext({ profile: options.profile, projectRoot });
  const nextEntries: Record<string, FellowLockEntry> = { ...lockfile.entries };
  const skippedFrozen: string[] = [];
  const deployedSkills: DeployedSkillResult[] = [];
  const deployedMcps: DeployedMcpResult[] = [];
  let fallbackAgentsBlock: string | undefined;

  const trackedContextKeys: string[] = [];
  const trackedMcps: FellowLockEntry[] = [];
  for (const entry of entries) {
    if (entry.mode === "frozen") {
      skippedFrozen.push(entry.canonicalKey);
      continue;
    }
    if (entry.itemType === "mcp") {
      trackedMcps.push(entry);
    } else {
      trackedContextKeys.push(entry.canonicalKey);
    }
  }

  let resolvedProject = lockfile.project ?? detectProjectSlug(projectRoot, options.project) ?? undefined;
  if (trackedContextKeys.length > 0) {
    const projectSlug = requireProjectSlug(projectRoot, options.project);
    resolvedProject = projectSlug;
    const pullRes = await auth.client.pullContext(projectSlug, trackedContextKeys);
    fallbackAgentsBlock = pullRes.agentsManagedBlock;
    for (const item of pullRes.items) {
      const { lockEntry, result } = await deployPulledSkillItem({
        projectRoot,
        item,
        targets,
        client: auth.client,
        previousEntry: nextEntries[item.canonicalKey],
      });
      nextEntries[item.canonicalKey] = lockEntry;
      deployedSkills.push(result);
    }
  }

  for (const mcpEntry of trackedMcps) {
    const detail = await auth.client.getCatalogItem("mcp", mcpEntry.slug);
    const { lockEntry, result } = deployMcpServerItem({
      projectRoot,
      item: detail,
      targets,
    });
    nextEntries[lockEntry.canonicalKey] = lockEntry;
    deployedMcps.push(result);
  }

  const agentsStatus = upsertAgentsManagedSection(
    projectRoot,
    Object.values(nextEntries),
    fallbackAgentsBlock,
  );

  saveLockfile(projectRoot, {
    schemaVersion: 1,
    ...(lockfile.serverUrl ? { serverUrl: lockfile.serverUrl } : {}),
    ...(resolvedProject ? { project: resolvedProject } : {}),
    targets,
    entries: nextEntries,
    updatedAt: new Date().toISOString(),
  });

  if (format === "json") {
    printJson({
      ok: true,
      mode: "sync",
      project: resolvedProject ?? null,
      syncedSkills: deployedSkills,
      syncedMcps: deployedMcps,
      skippedFrozen,
      agentsMd: agentsStatus,
    });
    return;
  }

  console.log(
    pc.green(
      `✓ 동기화 완료 (스킬·규칙 ${deployedSkills.length}건, MCP ${deployedMcps.length}건, 프리징 유지 ${skippedFrozen.length}건)`,
    ),
  );
}

export async function runDriftCommand(options: DriftCommandOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const projectRoot = resolveProjectRoot();
  const lockfile = loadLockfile(projectRoot);
  if (!lockfile) {
    throw new FellowCliError(
      "E_NOT_FOUND",
      `${LOCKFILE_RELATIVE_PATH} 파일을 찾을 수 없습니다.`,
      { hint: "'fellow install <key>' 를 먼저 실행하세요." },
    );
  }

  const projectSlug = requireProjectSlug(projectRoot, options.project);
  const auth = resolveAuthContext({ profile: options.profile, projectRoot });
  const entries = Object.values(lockfile.entries);

  const checkItems: DriftCheckItemRequestDto[] = [];
  const mcpChecks: Array<{
    canonicalKey: string;
    status: "up_to_date" | "drifted" | "frozen";
    baseHash: string;
    observedHash: string | null;
    missingFiles: string[];
    modifiedFiles: string[];
  }> = [];

  for (const entry of entries) {
    const report = computeLocalEntryHash(projectRoot, entry);
    if (entry.itemType === "mcp") {
      mcpChecks.push({
        canonicalKey: entry.canonicalKey,
        status: entry.mode === "frozen" ? "frozen" : report.matchesBase ? "up_to_date" : "drifted",
        baseHash: entry.baseHash,
        observedHash: report.observedHash,
        missingFiles: report.missingFiles,
        modifiedFiles: report.modifiedFiles,
      });
    } else {
      checkItems.push({
        canonicalKey: entry.canonicalKey,
        version: entry.version,
        baseHash: entry.baseHash,
        observedHash: report.observedHash,
        mode: entry.mode,
        targetPath: entry.targetPath,
      });
    }
  }

  const remote =
    checkItems.length > 0
      ? await auth.client.checkDrift(projectSlug, checkItems)
      : {
          checkedAt: new Date().toISOString(),
          summary: { up_to_date: 0, outdated: 0, drifted: 0, frozen: 0 },
          items: [],
        };

  const summary = { ...remote.summary };
  for (const m of mcpChecks) {
    summary[m.status] += 1;
  }

  if (format === "json") {
    printJson({
      ok: true,
      project: projectSlug,
      checkedAt: remote.checkedAt,
      summary,
      items: remote.items,
      mcpItems: mcpChecks,
    });
    return;
  }

  console.log(
    pc.bold(
      `드리프트 검진 (${projectSlug}): up_to_date=${summary.up_to_date}, outdated=${summary.outdated}, drifted=${summary.drifted}, frozen=${summary.frozen}`,
    ),
  );
  for (const item of remote.items) {
    const badge =
      item.status === "up_to_date"
        ? pc.green(item.status)
        : item.status === "frozen"
          ? pc.blue(item.status)
          : pc.yellow(item.status);
    console.log(`  - ${pc.cyan(item.canonicalKey)} [${badge}] v${item.lockedVersion} → v${item.latestVersion}`);
  }
  for (const m of mcpChecks) {
    const badge = m.status === "up_to_date" ? pc.green(m.status) : pc.yellow(m.status);
    console.log(`  - ${pc.cyan(m.canonicalKey)} [${badge}] (mcp local check)`);
  }
}

export async function runPublishCommand(
  targetPath: string,
  options: PublishCommandOptions,
): Promise<void> {
  const format = resolveOutputFormat(options);
  const projectRoot = resolveProjectRoot();
  const pkg = readLocalAssetPackage(targetPath, {
    itemType: options.type,
    slug: options.slug,
    title: options.title,
    description: options.description,
    version: options.version,
    visibility: options.visibility,
    audience: options.audience,
    runtime: options.runtime,
    tags: splitTagsOption(options.tags),
  });

  const auth = resolveAuthContext({ profile: options.profile, projectRoot });
  const revision = await auth.client.publishRevision(pkg.itemType, pkg.slug, {
    version: pkg.version,
    changelog: options.changelog?.trim() ?? "",
    title: pkg.title,
    description: pkg.description,
    ...(pkg.visibility ? { visibility: pkg.visibility } : {}),
    ...(pkg.audience ? { audience: pkg.audience } : {}),
    ...(pkg.runtime ? { runtime: pkg.runtime } : {}),
    ...(pkg.tags.length > 0 ? { tags: pkg.tags } : {}),
    contentBody: pkg.contentBody,
    files: pkg.files,
    ...(options.status ? { status: options.status } : {}),
  });

  if (format === "json") {
    printJson({
      ok: true,
      canonicalKey: pkg.canonicalKey,
      itemType: pkg.itemType,
      slug: pkg.slug,
      revision,
    });
    return;
  }

  console.log(pc.green(`✓ 발행 완료: ${pkg.canonicalKey} v${revision.version} (r${revision.revisionNo})`));
}

export async function runProposeCommand(
  targetPath: string,
  options: ProposeCommandOptions,
): Promise<void> {
  const format = resolveOutputFormat(options);
  const projectRoot = resolveProjectRoot();
  const lockfile = loadLockfile(projectRoot);
  const pkg = readLocalAssetPackage(targetPath, {
    itemType: options.type,
    slug: options.slug,
  });

  const canonicalKey = options.key?.trim()
    ? normalizeCanonicalKey(options.key)
    : pkg.canonicalKey;
  const matchedLock =
    lockfile?.entries[canonicalKey] ??
    Object.values(lockfile?.entries ?? {}).find((e) => e.slug === pkg.slug);

  const baseVersion = options.baseVersion?.trim() || matchedLock?.version || pkg.version;
  const summary = options.summary.trim();
  if (summary.length < 3) {
    throw new FellowCliError("E_VALIDATION_FAILED", "--summary 는 3자 이상 입력해야 합니다.");
  }

  const auth = resolveAuthContext({ profile: options.profile, projectRoot });
  const proposal = await auth.client.createCatalogProposal({
    canonicalKey,
    baseVersion,
    proposedContentBody: pkg.contentBody,
    proposedFiles: pkg.files,
    summary,
  });

  if (format === "json") {
    printJson({ ok: true, proposal });
    return;
  }

  console.log(pc.green("✓ 개선 제안이 승인 큐에 등록되었습니다."));
  console.log(`  제안 ID: ${proposal.id}`);
  console.log(`  대상:    ${pc.cyan(proposal.canonicalKey)} (base v${proposal.baseVersion})`);
  console.log(`  상태:    ${proposal.status}`);
}
