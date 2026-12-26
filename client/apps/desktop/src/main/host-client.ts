import {
  HostProbeBrandingSchema,
  MIN_COMPATIBLE_SERVER_VERSION,
  isServerVersionCompatible,
  normalizeServerUrl,
  type HostProbeResult,
  type HostProfile,
  type HostVerifyResult,
} from "@cowork/desktop-contract";

const PROBE_TIMEOUT_MS = 8_000;

/**
 * 인증 토큰이나 쿠키를 전혀 보내지 않고 공개 `/api/v1/branding` 메타만 조회해
 * 유효한 Cowork 서버인지와 데스크톱 최소 호환 버전을 충족하는지 검사합니다.
 */
export async function probeCoworkHost(rawUrl: string): Promise<HostProbeResult> {
  const normalizedUrl = normalizeServerUrl(rawUrl);
  if (!normalizedUrl) {
    return {
      ok: false,
      errorCode: "INVALID_URL",
      errorMessage: "올바른 http 또는 https Cowork 서버 주소를 입력해 주세요.",
      serverUrl: null,
      serverVersion: null,
    };
  }

  let response: Response;
  try {
    response = await fetch(`${normalizedUrl}/api/v1/branding`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : "네트워크 오류";
    return {
      ok: false,
      errorCode: "UNREACHABLE",
      errorMessage: `서버에 연결할 수 없어요: ${detail}`,
      serverUrl: normalizedUrl,
      serverVersion: null,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      errorCode: "NOT_COWORK_SERVER",
      errorMessage: `Cowork 공개 메타 정보를 찾지 못했어요 (HTTP ${response.status}).`,
      serverUrl: normalizedUrl,
      serverVersion: null,
    };
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("json")) {
    return {
      ok: false,
      errorCode: "NOT_COWORK_SERVER",
      errorMessage: "응답 형식이 올바른 Cowork 서버가 아니에요.",
      serverUrl: normalizedUrl,
      serverVersion: null,
    };
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return {
      ok: false,
      errorCode: "NOT_COWORK_SERVER",
      errorMessage: "서버 응답 JSON을 해석하지 못했어요.",
      serverUrl: normalizedUrl,
      serverVersion: null,
    };
  }

  const parsed = HostProbeBrandingSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      errorCode: "NOT_COWORK_SERVER",
      errorMessage: "이 서버는 hostId 및 serverVersion 메타를 제공하지 않는 구버전이거나 Cowork 서버가 아니에요.",
      serverUrl: normalizedUrl,
      serverVersion: null,
    };
  }

  if (!isServerVersionCompatible(parsed.data.serverVersion, MIN_COMPATIBLE_SERVER_VERSION)) {
    return {
      ok: false,
      errorCode: "INCOMPATIBLE_VERSION",
      errorMessage: `호환되지 않는 서버 버전이에요 (현재 ${parsed.data.serverVersion}, 최소 ${MIN_COMPATIBLE_SERVER_VERSION}).`,
      serverUrl: normalizedUrl,
      serverVersion: parsed.data.serverVersion,
    };
  }

  return {
    ok: true,
    serverUrl: normalizedUrl,
    branding: parsed.data,
  };
}

/**
 * 저장된 Bearer 토큰을 외부 서버로 전송하기 전에 대상 서버의 불변 `hostId` 일치를 검증해
 * 주소 변경·DNS 변조·프록시 오설정으로 인한 토큰 유출 및 호스트 사칭을 차단합니다.
 */
export class HostIdentityGuard {
  private readonly verifiedByConnection = new Map<
    string,
    { serverUrl: string; hostId: string }
  >();
  private readonly mismatchedByConnection = new Map<
    string,
    { serverUrl: string; expectedHostId: string; actualHostId: string }
  >();

  invalidate(connectionId?: string): void {
    if (!connectionId) {
      this.verifiedByConnection.clear();
      this.mismatchedByConnection.clear();
      return;
    }
    this.verifiedByConnection.delete(connectionId);
    this.mismatchedByConnection.delete(connectionId);
  }

  syncWithProfiles(profiles: Record<string, HostProfile>): void {
    for (const [connectionId, entry] of this.verifiedByConnection.entries()) {
      const profile = profiles[connectionId];
      if (!profile || profile.serverUrl !== entry.serverUrl || profile.hostId !== entry.hostId) {
        this.verifiedByConnection.delete(connectionId);
      }
    }
    for (const [connectionId, entry] of this.mismatchedByConnection.entries()) {
      const profile = profiles[connectionId];
      if (
        !profile ||
        profile.serverUrl !== entry.serverUrl ||
        profile.hostId !== entry.expectedHostId
      ) {
        this.mismatchedByConnection.delete(connectionId);
      }
    }
  }

  async verify(profile: HostProfile): Promise<HostVerifyResult> {
    const probed = await probeCoworkHost(profile.serverUrl);
    if (!probed.ok) {
      return {
        ok: false,
        connectionId: profile.connectionId,
        reason:
          probed.errorCode === "INVALID_URL" ? "NOT_COWORK_SERVER" : probed.errorCode,
        expectedHostId: profile.hostId,
        actualHostId: null,
        errorMessage: probed.errorMessage,
      };
    }

    if (profile.hostId && probed.branding.hostId !== profile.hostId) {
      this.verifiedByConnection.delete(profile.connectionId);
      this.mismatchedByConnection.set(profile.connectionId, {
        serverUrl: profile.serverUrl,
        expectedHostId: profile.hostId,
        actualHostId: probed.branding.hostId,
      });
      return {
        ok: false,
        connectionId: profile.connectionId,
        reason: "HOST_MISMATCH",
        expectedHostId: profile.hostId,
        actualHostId: probed.branding.hostId,
        errorMessage:
          "연결된 서버의 hostId가 기존에 등록된 호스트와 다릅니다. 토큰 유출 방지를 위해 연결을 차단했어요.",
      };
    }

    this.mismatchedByConnection.delete(profile.connectionId);
    this.verifiedByConnection.set(profile.connectionId, {
      serverUrl: profile.serverUrl,
      hostId: probed.branding.hostId,
    });
    return {
      ok: true,
      connectionId: profile.connectionId,
      serverUrl: probed.serverUrl,
      branding: probed.branding,
    };
  }

  async ensureVerifiedBeforeAuth(
    profile: HostProfile,
  ): Promise<{ ok: true } | { ok: false; reason: string; detail: string }> {
    if (!profile.hostId) {
      return { ok: true };
    }

    const cached = this.verifiedByConnection.get(profile.connectionId);
    if (cached && cached.serverUrl === profile.serverUrl && cached.hostId === profile.hostId) {
      return { ok: true };
    }

    const result = await this.verify(profile);
    if (result.ok) {
      return { ok: true };
    }
    return {
      ok: false,
      reason: result.reason,
      detail: result.errorMessage,
    };
  }
}
