import { format } from "date-fns";

export interface ArchiveSource {
  url: string;
  fileName: string;
}

/** 경로 구분자·제어 문자처럼 압축을 풀 때 문제가 되는 문자를 바꿔 안전한 파일명으로 만듭니다. */
function toSafeFileName(raw: string): string {
  const safe = raw.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").trim();
  return /^\.*$/.test(safe) ? "image" : safe;
}

/** 이름이 겹치면 `사진 (2).png`처럼 번호를 붙입니다. Windows · macOS에 맞춰 대소문자는 구분하지 않습니다. */
export function toUniqueFileNames(rawNames: ReadonlyArray<string>): string[] {
  const used = new Set<string>();
  return rawNames.map((raw) => {
    const name = toSafeFileName(raw);
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let n = 2; used.has(candidate.normalize("NFC").toLowerCase()); n += 1) {
      candidate = `${stem} (${n})${extension}`;
    }
    used.add(candidate.normalize("NFC").toLowerCase());
    return candidate;
  });
}

/**
 * 원본 이미지를 모두 받아 ZIP 하나로 묶습니다.
 * 한 장이라도 실패하면 나머지 요청을 취소하고 예외를 던져, 불완전한 ZIP이 저장되지 않게 합니다.
 */
export async function buildImageArchive(
  sources: ReadonlyArray<ArchiveSource>,
  onProgress: (done: number) => void,
): Promise<Blob> {
  const controller = new AbortController();
  let done = 0;
  try {
    const [{ zipSync }, contents] = await Promise.all([
      import("fflate"),
      Promise.all(
        sources.map(async ({ url }) => {
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) throw new Error(`이미지를 받지 못했습니다. (HTTP ${response.status})`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          done += 1;
          onProgress(done);
          return bytes;
        }),
      ),
    ]);
    const names = toUniqueFileNames(sources.map((source) => source.fileName));
    // 이미지는 이미 압축된 형식이므로 다시 압축하지 않고 담기만 합니다(level 0).
    const archive = zipSync(
      Object.fromEntries(contents.map((bytes, i) => [names[i] ?? `image-${i + 1}`, bytes])),
      { level: 0 },
    );
    return new Blob([archive], { type: "application/zip" });
  } catch (error) {
    controller.abort();
    throw error;
  }
}

export function imageArchiveFileName(now: Date): string {
  return `cowork-images-${format(now, "yyyyMMdd-HHmmss")}.zip`;
}

export function saveBlob(blob: Blob, fileName: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // 큰 ZIP도 저장이 시작된 뒤에 해제되도록 여유를 둡니다.
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}
