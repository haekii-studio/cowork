import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPermissionRequestHandler,
  isAudioOnlyMediaRequest,
  resolveAllowedMediaOrigin,
  type MediaPermissionRequestDetails,
} from "../src/main/media-permissions.js";

function requestPermission(
  handler: ReturnType<typeof createPermissionRequestHandler>,
  permission: string,
  details: MediaPermissionRequestDetails = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    handler(null, permission, resolve, details);
  });
}

describe("isAudioOnlyMediaRequest", () => {
  it("오디오 전용 media 요청만 허용한다", () => {
    assert.equal(isAudioOnlyMediaRequest("media", { mediaTypes: ["audio"] }), true);
    assert.equal(isAudioOnlyMediaRequest("media", { mediaTypes: ["video"] }), false);
    assert.equal(isAudioOnlyMediaRequest("media", { mediaTypes: ["audio", "video"] }), false);
    assert.equal(isAudioOnlyMediaRequest("media", { mediaTypes: [] }), false);
    assert.equal(isAudioOnlyMediaRequest("media", {}), false);
    assert.equal(isAudioOnlyMediaRequest("geolocation", { mediaTypes: ["audio"] }), false);
  });
});

describe("resolveAllowedMediaOrigin", () => {
  it("https, cowork, 루프백 http만 정규화해 허용한다", () => {
    assert.equal(
      resolveAllowedMediaOrigin("https://app.example.com/voice?x=1"),
      "https://app.example.com",
    );
    assert.equal(resolveAllowedMediaOrigin("http://localhost:3000/rec"), "http://localhost:3000");
    assert.equal(resolveAllowedMediaOrigin("http://127.0.0.1:4000/"), "http://127.0.0.1:4000");
    assert.equal(resolveAllowedMediaOrigin("cowork://app/apps/voice"), "cowork://app");
  });

  it("비암호화 외부 http 및 비정상 URL을 거부한다", () => {
    assert.equal(resolveAllowedMediaOrigin("http://evil.example.com/"), null);
    assert.equal(resolveAllowedMediaOrigin("javascript:alert(1)"), null);
    assert.equal(resolveAllowedMediaOrigin(""), null);
    assert.equal(resolveAllowedMediaOrigin(undefined), null);
  });
});

describe("createPermissionRequestHandler", () => {
  it("기본 UI 권한(clipboard-sanitized-write, fullscreen, notifications)은 자동 허용한다", async () => {
    let confirmed = 0;
    const handler = createPermissionRequestHandler({
      confirmMicrophone: async () => {
        confirmed += 1;
        return false;
      },
      ensureOsMicrophoneAccess: async () => false,
    });

    assert.equal(await requestPermission(handler, "clipboard-sanitized-write"), true);
    assert.equal(await requestPermission(handler, "fullscreen"), true);
    assert.equal(await requestPermission(handler, "notifications"), true);
    assert.equal(confirmed, 0);
  });

  it("비디오 요청은 사용자 확인 없이 즉시 거부한다", async () => {
    let confirmed = 0;
    const handler = createPermissionRequestHandler({
      confirmMicrophone: async () => {
        confirmed += 1;
        return true;
      },
      ensureOsMicrophoneAccess: async () => true,
    });

    const allowed = await requestPermission(handler, "media", {
      mediaTypes: ["video"],
      requestingUrl: "https://app.example.com/",
    });
    assert.equal(allowed, false);
    assert.equal(confirmed, 0);
  });

  it("최초 승인 시 세션 캐시에 저장해 같은 출처 재요청에서는 다시 묻지 않는다", async () => {
    let confirmed = 0;
    let osChecks = 0;
    const handler = createPermissionRequestHandler({
      confirmMicrophone: async () => {
        confirmed += 1;
        return true;
      },
      ensureOsMicrophoneAccess: async () => {
        osChecks += 1;
        return true;
      },
    });

    const details = { mediaTypes: ["audio"], requestingUrl: "https://voice.example.com/a" };
    assert.equal(await requestPermission(handler, "media", details), true);
    assert.equal(await requestPermission(handler, "media", details), true);
    assert.equal(confirmed, 1);
    assert.equal(osChecks, 2);
  });

  it("사용자 거부 또는 OS 권한 거부 시 false를 반환하고 캐시에 남기지 않는다", async () => {
    let allowUser = false;
    let allowOs = false;
    let confirmed = 0;
    const handler = createPermissionRequestHandler({
      confirmMicrophone: async () => {
        confirmed += 1;
        return allowUser;
      },
      ensureOsMicrophoneAccess: async () => allowOs,
    });

    const details = { mediaTypes: ["audio"], requestingUrl: "https://voice.example.com/" };
    assert.equal(await requestPermission(handler, "media", details), false);

    allowUser = true;
    assert.equal(await requestPermission(handler, "media", details), false);

    allowOs = true;
    assert.equal(await requestPermission(handler, "media", details), true);
    assert.equal(confirmed, 3);
  });

  it("같은 출처의 동시 요청 2건은 확인 다이얼로그를 1회만 호출한다", async () => {
    let confirmed = 0;
    let resolveConfirm!: (value: boolean) => void;
    const confirmPromise = new Promise<boolean>((resolve) => {
      resolveConfirm = resolve;
    });

    const handler = createPermissionRequestHandler({
      confirmMicrophone: async () => {
        confirmed += 1;
        return confirmPromise;
      },
      ensureOsMicrophoneAccess: async () => true,
    });

    const details = { mediaTypes: ["audio"], securityOrigin: "https://voice.example.com" };
    const p1 = requestPermission(handler, "media", details);
    const p2 = requestPermission(handler, "media", details);
    resolveConfirm(true);

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1, true);
    assert.equal(r2, true);
    assert.equal(confirmed, 1);
  });
});
