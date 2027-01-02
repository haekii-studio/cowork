import { useEffect, useRef, useSyncExternalStore } from "react";
import { Badge, BottomSheet, Button, Divider, ModalDialog } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import type { OAuthScope } from "@/shared/api/types";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { BrandMark } from "@/shared/ui/brand-mark";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import { Icon } from "@/shared/ui/icon";

const MOBILE_QUERY = "(max-width: 767px)";

function subscribeMobile(listener: () => void): () => void {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", listener);
  return () => mql.removeEventListener("change", listener);
}

function getMobileSnapshot(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

export interface PendingOAuthConsent {
  appSlug: string;
  appTitle: string;
  appIconUrl: string | null;
  origin: string;
  clientId: string;
  scopes: OAuthScope[];
  codeChallenge: string;
  redirectUri?: string;
  state?: string;
}

interface OAuthConsentDialogProps {
  request: PendingOAuthConsent | null;
  submitting: boolean;
  onApprove: () => void;
  onDeny: () => void;
}

/**
 * 인앱 계정 연결 승인 UI.
 * - 데스크탑: 중앙 ModalDialog
 * - 모바일(≤767px): 엄지 도달 영역에 맞춰 하단에서 올라오는 Haekii UI BottomSheet
 */
export function OAuthConsentDialog({
  request,
  submitting,
  onApprove,
  onDeny,
}: OAuthConsentDialogProps) {
  const desktopDialogRef = useRef<HTMLDialogElement>(null);
  const mobileSheetRef = useRef<HTMLDialogElement>(null);
  const branding = useWorkspaceBranding();
  const isMobile = useSyncExternalStore(subscribeMobile, getMobileSnapshot, () => false);

  useEffect(() => {
    const active = isMobile ? mobileSheetRef.current : desktopDialogRef.current;
    const inactive = isMobile ? desktopDialogRef.current : mobileSheetRef.current;
    if (inactive?.open) inactive.close();
    if (!active) return;

    if (request) {
      if (!active.open) active.showModal();
    } else if (active.open) {
      active.close();
    }
  }, [request, isMobile]);

  const handleClose = () => {
    if (request && !submitting) onDeny();
  };

  const body = request ? (
    <div className={isMobile ? "fellow-consent-shell fellow-consent-shell-mobile" : "fellow-dialog-content fellow-consent-shell"}>
      <div className="fellow-consent-bridge-row" aria-hidden="true">
        <div className="fellow-consent-node">
          <BrandMark branding={branding} size="m" />
        </div>
        <span className="fellow-consent-connector">
          <Icon name="link" size={16} />
        </span>
        <div className="fellow-consent-node fellow-consent-node-app">
          {request.appIconUrl ? (
            <img src={resolveHostAssetUrl(request.appIconUrl)} alt="" className="fellow-consent-app-img" />
          ) : (
            <Icon name="grid" variant="duotone" size={22} />
          )}
        </div>
      </div>

      <div className="fellow-consent-head">
        <h2 className="fellow-dialog-title">
          {request.appTitle}에 {branding.name} 계정 연결
        </h2>
        <p className="fellow-consent-origin fellow-mono">{request.origin}</p>
      </div>

      <Divider decorative />

      <div className="fellow-consent-scopes">
        <div className="fellow-consent-scopes-title">요청한 권한</div>
        <ul className="fellow-consent-scope-list">
          {request.scopes.map((scope) => {
            const meta = OAUTH_SCOPE_MAP[scope];
            return (
              <li key={scope} className="fellow-consent-scope-item">
                <span className="fellow-consent-scope-icon" aria-hidden="true">
                  <Icon name={meta?.icon ?? "shield"} variant="duotone" size={16} />
                </span>
                <div className="fellow-consent-scope-text">
                  <div className="fellow-consent-scope-label">
                    <span>{meta?.label ?? scope}</span>
                    <Badge variant="outlined" size="xs" className="fellow-mono">
                      {scope}
                    </Badge>
                  </div>
                  {meta?.description ? (
                    <p className="fellow-consent-scope-desc">{meta.description}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="fellow-consent-footnote">
        연결 후에도 <strong>내 계정</strong>에서 언제든 이 앱의 접근 권한을 철회할 수 있습니다.
      </p>

      <div className="fellow-consent-actions">
        <Button
          type="button"
          variant="outlined"
          size="m"
          disabled={submitting}
          onClick={onDeny}
        >
          거절
        </Button>
        <Button
          type="button"
          color="brand"
          variant="accent"
          size="m"
          loading={submitting}
          start={<Icon name="check-circle" size={16} />}
          onClick={onApprove}
        >
          허용하고 계속
        </Button>
      </div>
    </div>
  ) : null;

  if (isMobile) {
    return (
      <BottomSheet
        id="fellow-oauth-consent-sheet"
        ref={mobileSheetRef}
        label="인앱 계정 연결 승인"
        onClose={handleClose}
      >
        {body}
      </BottomSheet>
    );
  }

  return (
    <ModalDialog
      id="fellow-oauth-consent-dialog"
      ref={desktopDialogRef}
      size="s"
      label="인앱 계정 연결 승인"
      onClose={handleClose}
    >
      {body}
    </ModalDialog>
  );
}
