/**
 * 원격 MCP 도구의 쓰기 위험성 판별, 시크릿 마스킹, 스키마 기반 기본 인자 생성을 담당하는 순수 도메인 정책입니다.
 */
export class McpToolSafetyPolicy {
  private static readonly WRITE_TOOL_NAME_RE =
    /(?:^|[_-])(create|update|delete|remove|write|post|put|patch|send|publish|approve|reject|execute|run|set|add|drop|insert|upsert|destroy|revoke|invite|close|archive|move|assign|upload)(?:$|[_-])/i;

  private static readonly WRITE_TOOL_DESC_RE =
    /(생성|수정|삭제|등록|발송|게시|승인|거절|변경|업로드|초대)/;

  private static readonly SECRET_KEY_RE =
    /secret|token|password|passwd|authorization|api[_-]?key|cookie/i;

  private static readonly REDACTED = "[REDACTED]";
  private static readonly DEFAULT_MAX_OUTPUT_CHARS = 65_536;
  private static readonly MAX_SAMPLE_DEPTH = 2;

  static isWriteTool(toolName: string, description?: string): boolean {
    const normalized = toolName.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
    if (McpToolSafetyPolicy.WRITE_TOOL_NAME_RE.test(normalized)) {
      return true;
    }
    if (!description) return false;
    return McpToolSafetyPolicy.WRITE_TOOL_DESC_RE.test(description);
  }

  static isSensitiveKey(key: string): boolean {
    return McpToolSafetyPolicy.SECRET_KEY_RE.test(key);
  }

  static redactSecrets(value: unknown, seen = new WeakSet<object>()): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value !== "object") return value;

    if (seen.has(value)) {
      return "[CIRCULAR]";
    }
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => McpToolSafetyPolicy.redactSecrets(item, seen));
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (McpToolSafetyPolicy.isSensitiveKey(key)) {
        result[key] = McpToolSafetyPolicy.REDACTED;
      } else {
        result[key] = McpToolSafetyPolicy.redactSecrets(entry, seen);
      }
    }
    return result;
  }

  static capOutputSize(
    value: unknown,
    maxChars = McpToolSafetyPolicy.DEFAULT_MAX_OUTPUT_CHARS,
  ): unknown {
    if (value === null || value === undefined) return value;
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      return String(value).slice(0, maxChars);
    }
    if (serialized === undefined || serialized.length <= maxChars) {
      return value;
    }
    return {
      truncated: true,
      originalChars: serialized.length,
      maxChars,
      preview: serialized.slice(0, maxChars),
    };
  }

  static buildSampleArgs(
    inputJsonSchema: Record<string, unknown>,
    depth = 0,
  ): Record<string, unknown> {
    const rawProps = inputJsonSchema.properties;
    if (typeof rawProps !== "object" || rawProps === null || Array.isArray(rawProps)) {
      return {};
    }

    const sample: Record<string, unknown> = {};
    for (const [key, rawPropSchema] of Object.entries(rawProps as Record<string, unknown>)) {
      if (McpToolSafetyPolicy.isSensitiveKey(key)) {
        sample[key] = "";
        continue;
      }
      sample[key] = McpToolSafetyPolicy.sampleValueForSchema(rawPropSchema, depth);
    }
    return sample;
  }

  private static sampleValueForSchema(rawSchema: unknown, depth: number): unknown {
    if (typeof rawSchema !== "object" || rawSchema === null || Array.isArray(rawSchema)) {
      return "";
    }
    const schema = rawSchema as Record<string, unknown>;

    if (schema.default !== undefined) {
      return schema.default;
    }
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      return schema.enum[0];
    }

    const rawType = Array.isArray(schema.type) ? schema.type[0] : schema.type;
    switch (rawType) {
      case "string":
        return "";
      case "number":
      case "integer":
        return typeof schema.minimum === "number" ? schema.minimum : 0;
      case "boolean":
        return false;
      case "array":
        return [];
      case "object":
        return depth < McpToolSafetyPolicy.MAX_SAMPLE_DEPTH
          ? McpToolSafetyPolicy.buildSampleArgs(schema, depth + 1)
          : {};
      case "null":
        return null;
      default:
        return "";
    }
  }
}
