import dns from "node:dns/promises";
import net from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "0.0.0.0",
  "metadata.google.internal",
  "metadata",
]);

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".arpa"];

export class SsrfGuardError extends Error {
  readonly reason: "blocked" | "dns_failed";

  constructor(reason: "blocked" | "dns_failed", message: string) {
    super(message);
    this.name = "SsrfGuardError";
    this.reason = reason;
  }
}

function stripIpv6Brackets(host: string): string {
  if (host.startsWith("[") && host.endsWith("]")) {
    return host.slice(1, -1);
  }
  return host;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
  return false;
}

function expandIpv6Groups(ip: string): number[] | null {
  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];

  if (halves.length === 1) {
    if (left.length !== 8) return null;
    return left.map((g) => parseInt(g, 16));
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  const expanded = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (expanded.length !== 8) return null;
  const numbers = expanded.map((g) => parseInt(g, 16));
  if (numbers.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return numbers;
}

function isBlockedIpv6(ip: string): boolean {
  const withoutZone = ip.includes("%") ? ip.slice(0, ip.indexOf("%")) : ip;
  if (withoutZone === "::" || withoutZone === "::1") return true;

  const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(withoutZone);
  if (mappedDotted?.[1]) {
    return isBlockedIpv4(mappedDotted[1]);
  }

  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(withoutZone);
  if (mappedHex?.[1] && mappedHex[2]) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    return isBlockedIpv4(v4);
  }

  const groups = expandIpv6Groups(withoutZone);
  if (!groups) return true;

  const first = groups[0]!;
  if (groups.every((g) => g === 0)) return true; // ::
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (first === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if (
    first === 0x0064 &&
    groups[1] === 0xff9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  ) {
    return true; // 64:ff9b::/96 NAT64
  }
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const hi = groups[6]!;
    const lo = groups[7]!;
    const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    return isBlockedIpv4(v4);
  }

  return false;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = stripIpv6Brackets(rawIp.trim().toLowerCase());
  const family = net.isIP(ip);
  if (family === 4) {
    return isBlockedIpv4(ip);
  }
  if (family === 6) {
    return isBlockedIpv6(ip);
  }
  return true;
}

export function parseAndValidatePublicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SsrfGuardError("blocked", "유효한 HTTP(S) URL 형식이 아닙니다.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfGuardError("blocked", "HTTP 또는 HTTPS 프로토콜만 허용됩니다.");
  }

  if (parsed.username || parsed.password) {
    throw new SsrfGuardError("blocked", "인증 정보가 포함된 URL은 허용되지 않습니다.");
  }

  const hostname = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new SsrfGuardError("blocked", "내부 호스트명 또는 로컬 주소는 허용되지 않습니다.");
  }

  if (net.isIP(hostname) !== 0 && isBlockedIpAddress(hostname)) {
    throw new SsrfGuardError("blocked", "사설 또는 예약 IP 대역은 허용되지 않습니다.");
  }

  return parsed;
}

export async function assertPublicHttpTarget(url: URL): Promise<void> {
  const hostname = stripIpv6Brackets(url.hostname.toLowerCase());
  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new SsrfGuardError("blocked", "사설 또는 예약 IP 대역은 허용되지 않습니다.");
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new SsrfGuardError("dns_failed", "대상 호스트의 DNS 주소를 확인할 수 없습니다.");
  }

  if (records.length === 0) {
    throw new SsrfGuardError("blocked", "대상 호스트의 주소를 확인할 수 없습니다.");
  }

  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new SsrfGuardError("blocked", "내부 네트워크 IP로 해석되는 호스트는 차단됩니다.");
    }
  }
}
