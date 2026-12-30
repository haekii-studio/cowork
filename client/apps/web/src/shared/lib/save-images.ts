export interface ImageSource {
  url: string;
  fileName: string;
  mimeType: string;
}

/** 연속 다운로드를 브라우저가 누락하지 않도록 두는 간격 */
const DOWNLOAD_INTERVAL_MS = 300;

/** iPadOS는 데스크톱 Safari와 같은 UA를 쓰므로 터치 지원 여부로 구분합니다. */
function isAppleMobile(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

/**
 * iOS는 `<a download>`가 사진 앱이 아닌 파일 앱에 저장하므로, 공유 시트의 "이미지 저장"을 써야 합니다.
 * Android와 데스크톱은 파일로 내려받아도 갤러리·다운로드 폴더에 이미지로 남아 일반 다운로드를 씁니다.
 */
export function usesShareSheet(): boolean {
  return isAppleMobile() && typeof navigator.share === "function";
}

/** 원본을 모두 받습니다. 한 장이라도 실패하면 나머지 요청을 취소하고 예외를 던집니다. */
export async function fetchImageFiles(
  sources: ReadonlyArray<ImageSource>,
  onProgress: (done: number) => void,
): Promise<File[]> {
  const controller = new AbortController();
  let done = 0;
  try {
    return await Promise.all(
      sources.map(async ({ url, fileName, mimeType }) => {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`이미지를 받지 못했습니다. (HTTP ${response.status})`);
        const file = new File([await response.arrayBuffer()], fileName, { type: mimeType });
        done += 1;
        onProgress(done);
        return file;
      }),
    );
  } catch (error) {
    controller.abort();
    throw error;
  }
}

/**
 * 공유 시트를 엽니다. 이미지를 받는 동안 사용자 동작의 유효 시간이 지나 브라우저가 거부하면
 * `needs-tap`을 돌려주며, 이때는 한 번 더 누를 때 같은 파일로 다시 호출해야 합니다.
 */
export async function shareImageFiles(
  files: File[],
): Promise<"shared" | "cancelled" | "needs-tap" | "unsupported"> {
  if (!navigator.canShare?.({ files })) return "unsupported";
  try {
    await navigator.share({ files });
    return "shared";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    if (error instanceof DOMException && error.name === "NotAllowedError") return "needs-tap";
    throw error;
  }
}

/** 이미지를 한 장씩 개별 파일로 내려받습니다. */
export async function downloadImageFiles(files: ReadonlyArray<File>): Promise<void> {
  for (const [index, file] of files.entries()) {
    if (index > 0) await new Promise((resolve) => window.setTimeout(resolve, DOWNLOAD_INTERVAL_MS));
    const blobUrl = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // 여러 파일 다운로드 허용을 묻는 동안 해제되지 않도록 여유를 둡니다.
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  }
}
