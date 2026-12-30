import { useCallback, useSyncExternalStore } from "react";
import { useToast } from "@haekii-studio/ui-react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { ChatAttachmentView } from "@/shared/api/types";
import { buildImageArchive, imageArchiveFileName, saveBlob } from "@/shared/lib/image-archive";

export type ImageArchiveState =
  | { status: "idle" }
  | { status: "running"; done: number }
  | { status: "error" };

const IDLE: ImageArchiveState = { status: "idle" };

/**
 * 메시지 행과 확대 보기가 같은 진행 상태를 보고, 가상 스크롤로 행이 사라져도 중복 실행되지 않도록
 * 컴포넌트 밖에서 이미지 묶음별 상태를 보관합니다.
 */
const states = new Map<string, ImageArchiveState>();
const listeners = new Set<() => void>();

function setArchiveState(key: string, next: ImageArchiveState): void {
  if (next.status === "idle") states.delete(key);
  else states.set(key, next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 이미지 묶음을 ZIP 하나로 내려받습니다. */
export function useImageArchiveDownload(images: ReadonlyArray<ChatAttachmentView>): {
  state: ImageArchiveState;
  download: () => void;
} {
  const toast = useToast();
  const key = images.map((image) => image.id).join(",");
  const state = useSyncExternalStore(subscribe, () => states.get(key) ?? IDLE);

  const download = useCallback(() => {
    if (states.get(key)?.status === "running") return;
    setArchiveState(key, { status: "running", done: 0 });
    const sources = images.map((image) => ({
      url: resolveHostAssetUrl(image.url),
      fileName: image.fileName,
    }));
    void buildImageArchive(sources, (done) => setArchiveState(key, { status: "running", done })).then(
      (archive) => {
        saveBlob(archive, imageArchiveFileName(new Date()));
        setArchiveState(key, IDLE);
        toast.show({ title: `이미지 ${images.length}장을 ZIP으로 저장했어요.`, color: "success" });
      },
      () => {
        setArchiveState(key, { status: "error" });
        toast.show({ title: "이미지를 모두 받지 못했어요. 다시 시도해 주세요.", color: "danger" });
      },
    );
  }, [images, key, toast]);

  return { state, download };
}
