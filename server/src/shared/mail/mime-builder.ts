import crypto from "node:crypto";

export interface MimeBuildInput {
  fromAddress: string;
  fromName?: string | null;
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  date: Date;
}

const PLAIN_ASCII_HEADER_RE = /^[\x20-\x7e]*$/;
const SPECIAL_HEADER_TOKEN_RE = /["<>()=]/;
const MAX_ENCODED_CHUNK_BYTES = 45;

/**
 * RFC 2047 인코딩으로 비ASCII(한글 등) 헤더를 안전하게 분할합니다.
 * 코드포인트 단위로 바이트 상한을 맞춰 멀티바이트 문자가 경계에서 깨지지 않게 합니다.
 */
export function encodeMimeHeaderValue(value: string): string {
  const cleaned = value.replace(/[\r\n]+/g, " ").trim();
  if (!cleaned) return "";

  if (
    cleaned.length <= 70 &&
    PLAIN_ASCII_HEADER_RE.test(cleaned) &&
    !SPECIAL_HEADER_TOKEN_RE.test(cleaned) &&
    !cleaned.includes("=?")
  ) {
    return cleaned;
  }

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of cleaned) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (current && currentBytes + chBytes > MAX_ENCODED_CHUNK_BYTES) {
      chunks.push(`=?UTF-8?B?${Buffer.from(current, "utf8").toString("base64")}?=`);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) {
    chunks.push(`=?UTF-8?B?${Buffer.from(current, "utf8").toString("base64")}?=`);
  }

  return chunks.join("\r\n ");
}

/**
 * RFC 2045 Base64 76자 줄바꿈을 적용해 긴 HTML·한글 본문이
 * SMTP 998바이트 행 길이 제한에 걸리지 않도록 보장합니다.
 */
export function encodeBase64Lines(content: string): string {
  const normalized = content.replace(/\r?\n/g, "\r\n");
  const encoded = Buffer.from(normalized, "utf8").toString("base64");
  return encoded.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

export function buildMimeMessage(input: MimeBuildInput): string {
  // SMTP 헤더 인젝션(CRLF)을 차단하기 위해 봉투 주소를 사전에 검증합니다.
  if (/[\r\n]/.test(input.fromAddress) || /[\r\n]/.test(input.to)) {
    throw new Error("SMTP 주소에 허용되지 않는 개행 문자가 포함되어 있습니다.");
  }

  const domainPart = input.fromAddress.split("@")[1]?.replace(/[^A-Za-z0-9.-]/g, "") || "fellow.local";
  const encodedFromName = input.fromName ? encodeMimeHeaderValue(input.fromName) : "";
  const fromHeader = encodedFromName
    ? `${encodedFromName} <${input.fromAddress}>`
    : `<${input.fromAddress}>`;

  const headers = [
    `From: ${fromHeader}`,
    `To: <${input.to}>`,
    `Subject: ${encodeMimeHeaderValue(input.subject)}`,
    `Date: ${input.date.toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domainPart}>`,
    "MIME-Version: 1.0",
  ];

  if (input.html) {
    const boundary = `fellow_${crypto.randomBytes(16).toString("hex")}`;
    return [
      ...headers,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      encodeBase64Lines(input.text),
      `--${boundary}`,
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      encodeBase64Lines(input.html),
      `--${boundary}--`,
    ].join("\r\n");
  }

  return [
    ...headers,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodeBase64Lines(input.text),
  ].join("\r\n");
}
