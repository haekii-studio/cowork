import { useEffect, useRef } from "react";
import { Badge, Button, Divider, ModalDialog } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import type { OAuthScope } from "@/shared/api/types";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { BrandMark } from "@/shared/ui/brand-mark";
import { Icon } from "@/shared/ui/icon";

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

export function OAuthConsentDialog({
  request,
  submitting,
  onApprove,
  onDeny,
}: OAuthConsentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const branding = useWorkspaceBranding();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (request) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [request]);

  return (
    <ModalDialog
      id="den-oauth-consent-dialog"
      ref={dialogRef}
      size="s"
      label="인앱 계정 연결 승인"
      onClose={() => {
        if (request && !submitting) onDeny();
      }}
    >
      {request ? (
        <div className="den-dialog-content den-consent-shell">
          <div className="den-consent-bridge-row" aria-hidden="true">
            <div className="den-consent-node">
              <BrandMark branding={branding} size="m" />
            </div>
            <span className="den-consent-connector">
              <Icon name="link" size={16} />
            </span>
            <div className="den-consent-node den-consent-node-app">
              {request.appIconUrl ? (
                <img src={request.appIconUrl} alt="" className="den-consent-app-img" />
              ) : (
                <Icon name="grid" variant="duotone" size={22} />
              )}
            </div>
          </div>

          <div className="den-consent-head">
            <h2 className="den-dialog-title">
              {request.appTitle}에 Den 계정 연결
            </h2>
            <p className="den-consent-origin den-mono">{request.origin}</p>
          </div>

          <Divider decorative />

          <div className="den-consent-scopes">
            <div className="den-consent-scopes-title">요청한 권한</div>
            <ul className="den-consent-scope-list">
              {request.scopes.map((scope) => {
                const meta = OAUTH_SCOPE_MAP[scope];
                return (
                  <li key={scope} className="den-consent-scope-item">
                    <span className="den-consent-scope-icon" aria-hidden="true">
                      <Icon name={meta?.icon ?? "shield"} variant="duotone" size={16} />
                    </span>
                    <div className="den-consent-scope-text">
                      <div className="den-consent-scope-label">
                        <span>{meta?.label ?? scope}</span>
                        <Badge variant="outlined" size="xs" className="den-mono">
                          {scope}
                        </Badge>
                      </div>
                      {meta?.description ? (
                        <p className="den-consent-scope-desc">{meta.description}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="den-consent-footnote">
            연결 후에도 <strong>내 계정</strong>에서 언제든 이 앱의 접근 권한을 철회할 수 있습니다.
          </p>

          <div className="den-consent-actions">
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
      ) : null}
    </ModalDialog>
  );
}
