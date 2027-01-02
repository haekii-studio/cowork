/**
 * 레이어 1·2 저장 전 실제 시크릿 값 유입을 차단하는 순수 도메인 스캐너입니다.
 * 환경변수 이름표(${VAR}, <PLACEHOLDER>, YOUR_*)는 허용하고 실물 토큰 패턴만 감지합니다.
 */
export interface SecretFinding {
  line: number;
  patternName: string;
  message: string;
}

interface SecretPattern {
  name: string;
  regex: RegExp;
}

const SECRET_PATTERNS: ReadonlyArray<SecretPattern> = [
  { name: "GitHub 토큰", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: "GitHub Fine-Grained PAT", regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: "AWS Access Key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "npm 토큰", regex: /\bnpm_[A-Za-z0-9]{24,}\b/g },
  { name: "Anthropic API 키", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: "OpenAI 스타일 시크릿 키", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/g },
  { name: "Slack 토큰", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "Fellow PAT 실물", regex: /\b(?:fellow|cowork|den)_pat_[A-Za-z0-9_-]{20,}\b/g },
  { name: "PEM 개인키", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |)?PRIVATE KEY-----/g },
  {
    name: "하드코딩된 인증 할당",
    regex:
      /\b(?:password|passwd|api_key|apikey|access_token|secret_key|private_key)\s*[:=]\s*["']?(?!\$\{)(?!<)(?!YOUR_)(?!REPLACE_)(?!example)[A-Za-z0-9+/=_-]{16,}["']?/gi,
  },
];

export function scanSecretsInText(content: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    for (const pattern of SECRET_PATTERNS) {
      pattern.regex.lastIndex = 0;
      if (pattern.regex.test(line)) {
        findings.push({
          line: i + 1,
          patternName: pattern.name,
          message: `${i + 1}번째 줄에서 ${pattern.name} 패턴이 감지되었습니다. 실제 값은 금고에만 두고 이름표만 기록하세요.`,
        });
      }
    }
  }

  return findings;
}

export function scanSecretsInValue(value: unknown): SecretFinding[] {
  if (typeof value === "string") {
    return scanSecretsInText(value);
  }
  if (value === null || value === undefined) {
    return [];
  }
  return scanSecretsInText(JSON.stringify(value, null, 2));
}
