import { useCallback, useSyncExternalStore } from "react";
import { useToast } from "@haekii-studio/ui-react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { ChatAttachmentView } from "@/shared/api/types";
import {
  downloadImageFiles,
  fetchImageFiles,
  shareImageFiles,
  usesShareSheet,
} from "@/shared/lib/save-images";

export type ImageSaveState =
  | { status: "idle" }
  | { status: "running"; done: number }
  /** 이미지는 모두 받았고, 공유 시트를 열려면 사용자가 한 번 더 눌러야 합니다. */
  | { status: "ready"; files: File[] }
  | { status: "error" };

const IDLE: ImageSaveState = { status: "idle" };

/**
 * 메시지 행과 확대 보기가 같은 진행 상태를 보고, 가상 스크롤로 행이 사라져도 중복 실행되지 않도록
 * 컴포넌트 밖에서 이미지 묶음별 상태를 보관합니다.
 */
const states = new Map<string, ImageSaveState>();
const listeners = new Set<() => void>();

function setSaveState(key: string, next: ImageSaveState): void {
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

/** 이미지를 압축하지 않고 개별 이미지로 저장합니다. iOS는 공유 시트, 그 외에는 다운로드를 씁니다. */
export function useImageSave(images: ReadonlyArray<ChatAttachmentView>): {
  state: ImageSaveState;
  save: () => void;
} {
  const toast = useToast();
  const key = images.map((image) => image.id).join(",");
  const state = useSyncExternalStore(subscribe, () => states.get(key) ?? IDLE);

  const save = useCallback(() => {
    const current = states.get(key) ?? IDLE;
    if (current.status === "running") return;

    const run = async () => {
      let files: File[];
      if (current.status === "ready") {
        files = current.files;
      } else {
        setSaveState(key, { status: "running", done: 0 });
        files = await fetchImageFiles(
          images.map((image) => ({
            url: resolveHostAssetUrl(image.url),
            fileName: image.fileName,
            mimeType: image.mimeType,
          })),
          (done) => setSaveState(key, { status: "running", done }),
        );
      }
      if (usesShareSheet()) {
        const result = await shareImageFiles(files);
        if (result === "needs-tap") {
          setSaveState(key, { status: "ready", files });
          return;
        }
        if (result !== "unsupported") {
          setSaveState(key, IDLE);
          return;
        }
      }
      await downloadImageFiles(files);
      setSaveState(key, IDLE);
      toast.show({ title: `이미지 ${files.length}장을 내려받았어요.`, color: "success" });
    };

    run().catch(() => {
      setSaveState(key, { status: "error" });
      toast.show({ title: "이미지를 저장하지 못했어요. 다시 시도해 주세요.", color: "danger" });
    });
  }, [images, key, toast]);

  return { state, save };
}
