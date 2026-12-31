import { useEffect, useRef } from "react";
import { isDesktopRuntime } from "@/shared/platform/runtime";

interface OverlayEntry {
  id: string;
  pushedHref: string;
  suppressBack: boolean;
  close: () => void;
}

const OVERLAY_STATE_KEY = "__coworkOverlayId";
const stack: OverlayEntry[] = [];
let seq = 0;
let ignoreNextPopCount = 0;
let listenerBound = false;

/**
 * 시트·모달 안의 링크 클릭이나 검색 결과 선택처럼 라우트 이동을 동반해 오버레이를 닫을 때 호출합니다.
 * 닫힘 cleanup이 비동기 라우터 전환과 경쟁해 window.history.back()으로 직전 화면으로 되돌리는 문제를 막습니다.
 */
export function suppressNextOverlayBack(): void {
  const top = stack[stack.length - 1];
  if (top) {
    top.suppressBack = true;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readCurrentOverlayId(): string | null {
  if (typeof window === "undefined") return null;
  const state = window.history.state;
  if (!isRecord(state)) return null;
  const id = state[OVERLAY_STATE_KEY];
  return typeof id === "string" ? id : null;
}

function handlePopState(): void {
  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount -= 1;
    return;
  }
  const top = stack[stack.length - 1];
  if (!top) return;
  if (readCurrentOverlayId() !== top.id) {
    stack.pop();
    top.close();
  }
}

function ensurePopStateListener(): void {
  if (listenerBound || typeof window === "undefined") return;
  listenerBound = true;
  window.addEventListener("popstate", handlePopState);
}

function pushOverlay(id: string, close: () => void): void {
  if (typeof window === "undefined" || isDesktopRuntime()) return;
  ensurePopStateListener();
  const prevState = isRecord(window.history.state) ? window.history.state : {};
  const pushedHref = window.location.href;
  window.history.pushState({ ...prevState, [OVERLAY_STATE_KEY]: id }, "", pushedHref);
  stack.push({ id, pushedHref, suppressBack: false, close });
}

function removeOverlay(id: string): void {
  const index = stack.findIndex((item) => item.id === id);
  if (index === -1) return;
  const [entry] = stack.splice(index, 1);
  if (!entry || entry.suppressBack || typeof window === "undefined" || isDesktopRuntime()) return;

  // 링크 클릭으로 이미 다른 URL로 이동한 경우에는 history.back()을 호출하지 않아 라우트 전환을 보호합니다.
  if (window.location.href === entry.pushedHref && readCurrentOverlayId() === entry.id) {
    ignoreNextPopCount += 1;
    window.history.back();
  }
}

/**
 * 모달·시트·이미지 뷰어 등 오버레이가 열릴 때 히스토리 상태를 1단계 얹어,
 * 안드로이드 스와이프 뒤로가기(popstate) 시 페이지 이탈 대신 최상위 오버레이만 닫히게 합니다.
 */
export function useOverlayBackClose(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || typeof window === "undefined" || isDesktopRuntime()) {
      return;
    }
    seq += 1;
    const id = `cowork-overlay-${seq}`;
    pushOverlay(id, () => {
      onCloseRef.current();
    });
    return () => {
      removeOverlay(id);
    };
  }, [open]);
}
