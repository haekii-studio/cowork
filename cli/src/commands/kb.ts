import pc from "picocolors";
import { FellowCliError } from "../core/errors.js";
import { printJson, resolveOutputFormat, type OutputOptionInput } from "../core/output.js";
import { resolveAuthContext } from "./auth.js";

export interface KbBaseOptions extends OutputOptionInput {
  profile?: string;
}

export interface KbSearchOptions extends KbBaseOptions {
  namespace?: string;
}

export interface KbGetOptions extends KbBaseOptions {
  impact?: boolean;
}

export interface KbProposeOptions extends KbBaseOptions {
  domain: string;
  kind?: "create" | "update" | "supersede";
  patch: string;
  reason: string;
}

export async function runKbPinnedCommand(options: KbBaseOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const { client } = resolveAuthContext({ profile: options.profile });
  const summary = await client.getPinnedSummary();

  if (format === "json") {
    printJson({ ok: true, ...summary });
    return;
  }

  console.log(
    pc.bold(`핵심(pinned) 지식 요약 (${summary.items.length}/${summary.totalPinnedCount})`),
  );
  if (summary.markdown.trim()) {
    console.log(summary.markdown);
  } else if (summary.items.length === 0) {
    console.log(pc.dim("고정된 핵심 지식 항목이 없습니다."));
  } else {
    for (const item of summary.items) {
      console.log(`- ${pc.cyan(item.entityKey)} [${item.domainGroup}] ${item.title}: ${item.summary}`);
    }
  }
  if (summary.truncated) {
    console.log(pc.dim("(일부 항목이 생략되었습니다.)"));
  }
}

export async function runKbSearchCommand(
  query: string | undefined,
  options: KbSearchOptions,
): Promise<void> {
  const format = resolveOutputFormat(options);
  const { client } = resolveAuthContext({ profile: options.profile });
  const result = await client.searchEntities({
    q: query,
    namespace: options.namespace,
  });

  if (format === "json") {
    printJson({ ok: true, ...result });
    return;
  }

  if (result.items.length === 0) {
    console.log(pc.dim("검색 결과가 없습니다."));
    return;
  }

  for (const item of result.items) {
    const pin = item.pinned ? pc.yellow("★ ") : "";
    console.log(
      `${pin}${pc.cyan(item.entityKey)} ${pc.dim(`[${item.domainGroup}/${item.status}]`)} ${pc.bold(item.title)}`,
    );
    if (item.summary) {
      console.log(`  ${item.summary}`);
    }
  }
  if (result.nextCursor) {
    console.log(pc.dim(`(다음 페이지 커서: ${result.nextCursor})`));
  }
}

export async function runKbGetCommand(entityKey: string, options: KbGetOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const { client } = resolveAuthContext({ profile: options.profile });
  const entity = await client.getEntity(entityKey);
  const impact = options.impact ? await client.getEntityImpact(entityKey) : undefined;

  if (format === "json") {
    printJson(impact ? { ok: true, entity, impact } : { ok: true, ...entity });
    return;
  }

  console.log(`${pc.cyan(entity.entityKey)} ${pc.bold(entity.title)}`);
  console.log(`  분류:   ${entity.namespace} / ${entity.domainGroup}`);
  console.log(`  상태:   ${entity.status} (r${entity.currentRevisionNo})`);
  if (entity.summary) {
    console.log(`  요약:   ${entity.summary}`);
  }
  if (Object.keys(entity.attributes).length > 0) {
    console.log(`  속성:   ${JSON.stringify(entity.attributes)}`);
  }
  if (entity.outgoingRelations.length > 0) {
    console.log(pc.bold("  나가는 관계:"));
    for (const rel of entity.outgoingRelations) {
      console.log(`    -> (${rel.relationLabel ?? rel.relationType}) ${rel.entityKey} ${rel.title}`);
    }
  }
  if (entity.incomingRelations.length > 0) {
    console.log(pc.bold("  들어오는 관계:"));
    for (const rel of entity.incomingRelations) {
      console.log(`    <- (${rel.relationLabel ?? rel.relationType}) ${rel.entityKey} ${rel.title}`);
    }
  }

  if (impact) {
    console.log(pc.bold(`  영향도 (${impact.rootEntityKey}):`));
    console.log(`    직접 영향: ${impact.directEntities.length}건`);
    for (const node of impact.directEntities) {
      console.log(`      - ${node.entityKey} (${node.relationLabel}) ${node.title}`);
    }
    console.log(`    연쇄 영향: ${impact.transitiveEntities.length}건`);
    for (const node of impact.transitiveEntities) {
      console.log(`      - [depth ${node.depth}] ${node.entityKey} ${node.title}`);
    }
  }
}

export async function runKbProposeCommand(
  entityKey: string,
  options: KbProposeOptions,
): Promise<void> {
  const format = resolveOutputFormat(options);
  const kind = options.kind ?? "update";
  if (kind !== "create" && kind !== "update" && kind !== "supersede") {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      "--kind 는 create, update, supersede 중 하나여야 합니다.",
    );
  }

  let parsedPatch: unknown;
  try {
    parsedPatch = JSON.parse(options.patch);
  } catch {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      "--patch 는 유효한 JSON 객체 문자열이어야 합니다.",
    );
  }
  if (typeof parsedPatch !== "object" || parsedPatch === null || Array.isArray(parsedPatch)) {
    throw new FellowCliError("E_VALIDATION_FAILED", "--patch 는 JSON 객체({ ... })여야 합니다.");
  }

  const { client } = resolveAuthContext({ profile: options.profile });
  const proposal = await client.createProposal({
    entityKey,
    domainGroup: options.domain,
    kind,
    afterPatch: parsedPatch as Record<string, unknown>,
    reason: options.reason,
  });

  if (format === "json") {
    printJson({ ok: true, ...proposal });
    return;
  }

  console.log(pc.green("✓ 지식 변경 제안이 승인 큐에 등록되었습니다."));
  console.log(`  제안 ID: ${proposal.id}`);
  console.log(`  대상:    ${pc.cyan(proposal.entityKey)} [${proposal.domainGroup}]`);
  console.log(`  유형:    ${proposal.kind} (${proposal.status})`);
}
