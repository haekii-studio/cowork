import crypto from "node:crypto";
import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import {
  inferMimeType,
  isLikelyBinary,
  MAX_SKILL_ATTACHED_FILES,
  MAX_SKILL_BINARY_BYTES,
  normalizeAndValidateRelPath,
} from "../delivery/context-delivery.policy";
import { sha256Hex } from "../item/skill-governance.policy";

export interface IncomingSkillFilePayload {
  relPath: string;
  content?: string;
  contentBase64?: string;
  mimeType?: string;
  isBinary?: boolean;
  executable?: boolean;
}

export interface PreparedSkillFilePayload {
  relPath: string;
  buffer: Buffer;
  contentHash: string;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  executable: boolean;
  lineCount: number;
}

/**
 * 업로드된 텍스트·바이너리 첨부 파일 배열을 검증·정규화하고 CAS 저장용 바이트 버퍼를 준비한다.
 * 경로 탈출 차단, 크기·개수 상한, 텍스트 시크릿 스캔을 한 번에 적용한다.
 */
export function prepareSkillFilePayloads(
  files: ReadonlyArray<IncomingSkillFilePayload>,
  contextLabel: string,
): PreparedSkillFilePayload[] {
  if (files.length > MAX_SKILL_ATTACHED_FILES) {
    throw new DomainRuleViolation(
      `스킬 첨부 파일은 최대 ${MAX_SKILL_ATTACHED_FILES}개까지 등록할 수 있습니다.`,
      [{ field: "files", message: `현재 ${files.length}개 (상한 ${MAX_SKILL_ATTACHED_FILES}개)` }],
    );
  }

  const seenPaths = new Set<string>();
  const prepared: PreparedSkillFilePayload[] = [];

  for (const raw of files) {
    const relPath = normalizeAndValidateRelPath(raw.relPath);
    if (seenPaths.has(relPath)) {
      throw new DomainRuleViolation(`중복된 첨부 파일 경로가 포함되어 있습니다: '${relPath}'`, [
        { field: "files.relPath", message: relPath },
      ]);
    }
    seenPaths.add(relPath);

    let buffer: Buffer;
    let isBinary: boolean;
    const mimeType = inferMimeType(relPath, raw.mimeType);

    if (typeof raw.contentBase64 === "string" && raw.contentBase64.length > 0) {
      const cleanedBase64 = raw.contentBase64.replace(/\s+/g, "");
      buffer = Buffer.from(cleanedBase64, "base64");
      isBinary = raw.isBinary ?? isLikelyBinary(relPath, mimeType, buffer);
    } else if (typeof raw.content === "string") {
      const normalizedText = raw.content.replace(/\r\n/g, "\n");
      buffer = Buffer.from(normalizedText, "utf8");
      isBinary = raw.isBinary ?? false;
    } else {
      buffer = Buffer.alloc(0);
      isBinary = raw.isBinary ?? false;
    }

    if (buffer.length > MAX_SKILL_BINARY_BYTES) {
      throw new DomainRuleViolation(
        `첨부 파일 '${relPath}'의 크기가 10MB 상한을 초과합니다.`,
        [{ field: "files", message: `${relPath}: ${buffer.length} bytes` }],
      );
    }

    let lineCount: number;
    let contentHash: string;
    if (!isBinary) {
      const normalizedText = buffer.toString("utf8").replace(/\r\n/g, "\n");
      const findings = scanSecretsInText(normalizedText);
      if (findings.length > 0) {
        throw new DomainRuleViolation(
          findings[0]?.message ?? "첨부 파일에서 실물 시크릿 패턴이 감지되었습니다.",
          findings.map((f) => ({ field: `${contextLabel}/${relPath}`, message: f.message })),
        );
      }
      buffer = Buffer.from(normalizedText, "utf8");
      contentHash = sha256Hex(normalizedText);
      lineCount = normalizedText.length === 0 ? 0 : normalizedText.split("\n").length;
    } else {
      contentHash = sha256HexBinary(buffer);
      lineCount = 0;
    }

    const executable =
      raw.executable ?? (relPath.endsWith(".sh") || relPath.endsWith(".bash") || relPath.endsWith(".zsh"));

    prepared.push({
      relPath,
      buffer,
      contentHash,
      mimeType,
      sizeBytes: buffer.length,
      isBinary,
      executable,
      lineCount,
    });
  }

  return prepared;
}

function sha256HexBinary(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}
