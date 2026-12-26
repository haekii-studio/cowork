import { useEffect, useRef, useSyncExternalStore } from "react";
import { Badge, BottomSheet, Button, Divider, ModalDialog } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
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
    <div className={isMobile ? "cowork-consent-shell cowork-consent-shell-mobile" : "cowork-dialog-content cowork-consent-shell"}>
      <div className="cowork-consent-bridge-row" aria-hidden="true">
        <div className="cowork-consent-node">
          <BrandMark branding={branding} size="m" />
        </div>
        <span className="cowork-consent-connector">
          <Icon name="link" size={16} />
        </span>
        <div className="cowork-consent-node cowork-consent-node-app">
          {request.appIconUrl ? (
            <img src={resolveHostAssetUrl(request.appIconUrl)} alt="" className="cowork-consent-app-img" />
          ) : (
            <Icon name="grid" variant="duotone" size={22} />
          )}
        </div>
      </div>

      <div className="cowork-consent-head">
        <h2 className="cowork-dialog-title">
          {request.appTitle}에 {branding.name} 계정 연결
        </h2>
        <p className="cowork-consent-origin cowork-mono">{request.origin}</p>
      </div>

      <Divider decorative />

      <div className="cowork-consent-scopes">
        <div className="cowork-consent-scopes-title">요청한 권한</div>
        <ul className="cowork-consent-scope-list">
          {request.scopes.map((scope) => {
            const meta = OAUTH_SCOPE_MAP[scope];
            return (
              <li key={scope} className="cowork-consent-scope-item">
                <span className="cowork-consent-scope-icon" aria-hidden="true">
                  <Icon name={meta?.icon ?? "shield"} variant="duotone" size={16} />
                </span>
                <div className="cowork-consent-scope-text">
                  <div className="cowork-consent-scope-label">
                    <span>{meta?.label ?? scope}</span>
                    <Badge variant="outlined" size="xs" className="cowork-mono">
                      {scope}
                    </Badge>
                  </div>
                  {meta?.description ? (
                    <p className="cowork-consent-scope-desc">{meta.description}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="cowork-consent-footnote">
        연결 후에도 <strong>내 계정</strong>에서 언제든 이 앱의 접근 권한을 철회할 수 있습니다.
      </p>

      <div className="cowork-consent-actions">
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
        id="cowork-oauth-consent-sheet"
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
      id="cowork-oauth-consent-dialog"
      ref={desktopDialogRef}
      size="s"
      label="인앱 계정 연결 승인"
      onClose={handleClose}
    >
      {body}
    </ModalDialog>
  );
}
