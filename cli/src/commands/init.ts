import path from "node:path";
import pc from "picocolors";
import { FellowCliError } from "../core/errors.js";
import {
  ALL_ADAPTER_TARGETS,
  detectProjectSlug,
  loadLockfile,
  LOCKFILE_RELATIVE_PATH,
  parseTargetsOption,
  resolveProjectRoot,
  saveLockfile,
} from "../core/lockfile.js";
import { printJson, resolveOutputFormat, type OutputOptionInput } from "../core/output.js";
import { FellowHttpError } from "../infra/http-client.js";
import { getActiveProfile, normalizeServerUrl } from "../infra/profiles.js";
import { resolveAuthContext } from "./auth.js";

export interface InitCommandOptions extends OutputOptionInput {
  project?: string;
  url?: string;
  serverUrl?: boolean;
  targets?: string;
  profile?: string;
  register?: boolean;
  name?: string;
  visibility?: "public" | "private" | "internal";
}

/**
 * 프로젝트 `.fellow/lock.json`에 비비밀 메타데이터(serverUrl·project·targets)를 초기화합니다.
 * `--register` 지정 시 서버 프로젝트 존재 여부를 확인하고 없으면 자동 등록합니다.
 */
export async function runInitCommand(options: InitCommandOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const projectRoot = resolveProjectRoot();
  const existing = loadLockfile(projectRoot);

  let serverUrl = existing?.serverUrl;
  if (options.serverUrl === false) {
    serverUrl = undefined;
  } else if (options.url?.trim()) {
    try {
      serverUrl = normalizeServerUrl(options.url);
    } catch (err) {
      throw new FellowCliError(
        "E_VALIDATION_FAILED",
        err instanceof Error ? err.message : `잘못된 서버 URL입니다: '${options.url}'`,
      );
    }
  } else if (!serverUrl) {
    const profile = getActiveProfile(options.profile);
    if (profile?.serverUrl) {
      serverUrl = profile.serverUrl;
    } else if (process.env.FELLOW_SERVER_URL?.trim()) {
      serverUrl = normalizeServerUrl(process.env.FELLOW_SERVER_URL);
    }
  }

  const project =
    options.project?.trim() ||
    detectProjectSlug(projectRoot) ||
    path.basename(projectRoot).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const targets = parseTargetsOption(
    options.targets,
    existing?.targets ?? ALL_ADAPTER_TARGETS,
  );

  const lockfile = {
    schemaVersion: 1 as const,
    ...(serverUrl ? { serverUrl } : {}),
    ...(project ? { project } : {}),
    targets,
    entries: existing?.entries ?? {},
    updatedAt: new Date().toISOString(),
  };

  const lockPath = saveLockfile(projectRoot, lockfile);

  let registeredStatus: "existing" | "created" | "skipped" = "skipped";
  if (options.register) {
    if (!project) {
      throw new FellowCliError(
        "E_VALIDATION_FAILED",
        "서버에 등록할 프로젝트 슬러그를 결정할 수 없습니다.",
        { hint: "--project <slug> 옵션을 지정하세요." },
      );
    }
    const auth = resolveAuthContext({ profile: options.profile, projectRoot });
    try {
      await auth.client.getProject(project);
      registeredStatus = "existing";
    } catch (err) {
      if (err instanceof FellowHttpError && err.status === 404) {
        await auth.client.createProject({
          slug: project,
          name: options.name?.trim() || project,
          visibility: options.visibility ?? "public",
        });
        registeredStatus = "created";
      } else {
        throw err;
      }
    }
  }

  if (format === "json") {
    printJson({
      ok: true,
      projectRoot,
      lockFile: LOCKFILE_RELATIVE_PATH,
      lockPath,
      created: existing === null,
      project: lockfile.project ?? null,
      serverUrl: lockfile.serverUrl ?? null,
      targets: lockfile.targets,
      registered: registeredStatus,
    });
    return;
  }

  console.log(pc.green("✓ Fellow 프로젝트 초기화 완료"));
  console.log(`  프로젝트 루트: ${projectRoot}`);
  console.log(`  락파일:        ${LOCKFILE_RELATIVE_PATH} (${existing ? "updated" : "created"})`);
  if (lockfile.project) {
    console.log(`  프로젝트 키:   ${lockfile.project}`);
  }
  if (lockfile.serverUrl) {
    console.log(`  서버 URL:      ${lockfile.serverUrl}`);
  }
  console.log(`  어댑터 타깃:   ${lockfile.targets.join(", ")}`);
  if (options.register) {
    console.log(
      `  서버 등록:     ${registeredStatus === "created" ? "신규 등록됨" : "기존 프로젝트 확인됨"}`,
    );
  }
}
