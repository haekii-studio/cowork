import type { MailTemplatePayload } from "./mail-sender.port";

export interface MailBrandContext {
  workspaceName: string;
  tagline: string;
  themeColor: string;
  publicUrl: string;
  logoUrl?: string | null;
}

export interface RenderedMailTemplate {
  subject: string;
  text: string;
  html: string;
  fromName: string;
}

const DEFAULT_ACCENT = "#14161B";
const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;
const SANS_FONT =
  '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Malgun Gothic", "Segoe UI", Roboto, sans-serif';
const MONO_FONT = '"SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';
const PREHEADER_PAD = "&nbsp;&zwnj;".repeat(28);

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function relativeLuminance(hex: string): number {
  const m = HEX_COLOR_RE.exec(hex);
  if (!m || !m[1]) return 0;
  const r = Number.parseInt(m[1].slice(0, 2), 16) / 255;
  const g = Number.parseInt(m[1].slice(2, 4), 16) / 255;
  const b = Number.parseInt(m[1].slice(4, 6), 16) / 255;
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * 버튼 배경색 위 흰색 텍스트 가독성(WCAG AA 4.5:1)이 깨지지 않도록
 * 너무 밝은 테마 색상은 기본 잉크 블랙으로 폴백합니다.
 */
function resolveAccentColor(themeColor: string): string {
  const trimmed = themeColor.trim();
  if (!HEX_COLOR_RE.test(trimmed)) {
    return DEFAULT_ACCENT;
  }
  const lum = relativeLuminance(trimmed);
  const contrastWithWhite = 1.05 / (lum + 0.05);
  return contrastWithWhite >= 4.5 ? trimmed : DEFAULT_ACCENT;
}

function formatKoreanDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("year")}년 ${pick("month")}월 ${pick("day")}일 ${pick("hour")}:${pick("minute")} (KST)`;
}

function renderMetaRows(rows: Array<{ label: string; value: string; mono?: boolean }>): string {
  return rows
    .map((row, index) => {
      const borderTop = index === 0 ? "" : "border-top: 1px solid #E4E4E7;";
      const font = row.mono ? MONO_FONT : SANS_FONT;
      return `<tr>
        <td style="padding: 10px 14px; ${borderTop} font-family: ${SANS_FONT}; font-size: 12.5px; line-height: 18px; color: #63636B; width: 92px; vertical-align: top;">${escapeHtml(row.label)}</td>
        <td style="padding: 10px 14px; ${borderTop} font-family: ${font}; font-size: 13px; line-height: 18px; color: #14161B; font-weight: 500; word-break: break-word;">${escapeHtml(row.value)}</td>
      </tr>`;
    })
    .join("");
}

function renderPrimaryButton(label: string, href: string, accentColor: string): string {
  const safeHref = escapeHtml(href);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 24px 0 0 0;">
    <tr>
      <td align="center" bgcolor="${accentColor}" style="background-color: ${accentColor}; border-radius: 8px;">
        <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 12px 22px; font-family: ${SANS_FONT}; font-size: 14px; font-weight: 600; line-height: 20px; color: #FFFFFF; text-decoration: none; border-radius: 8px;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;
}

function wrapLayout(params: {
  brand: MailBrandContext;
  title: string;
  preheader: string;
  bodyHtml: string;
}): string {
  const workspaceName = params.brand.workspaceName.trim() || "Cowork";
  const tagline = params.brand.tagline.trim() || "팀의 대화와 사내 앱이 모이는 공간";
  const safeLogoUrl = sanitizeHttpUrl(params.brand.logoUrl);
  const safePublicUrl = sanitizeHttpUrl(params.brand.publicUrl);
  const hostLabel = safePublicUrl ? new URL(safePublicUrl).host : null;

  const logoHtml = safeLogoUrl
    ? `<td style="width: 38px; padding: 0 10px 0 0; vertical-align: middle;">
        <img src="${escapeHtml(safeLogoUrl)}" width="28" height="28" alt="${escapeHtml(workspaceName)}" style="display: block; width: 28px; height: 28px; border-radius: 7px; border: 1px solid #E4E4E7;" />
      </td>`
    : "";

  const footerLinkHtml =
    safePublicUrl && hostLabel
      ? `<a href="${escapeHtml(safePublicUrl)}" target="_blank" rel="noopener noreferrer" style="color: #63636B; text-decoration: underline;">${escapeHtml(hostLabel)}</a>`
      : "";

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F4F4F5; color: #14161B; font-family: ${SANS_FONT}; -webkit-font-smoothing: antialiased;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all; font-size: 1px; line-height: 1px; color: #F4F4F5;">
    ${escapeHtml(params.preheader)}${PREHEADER_PAD}
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#F4F4F5" style="background-color: #F4F4F5; width: 100%; border-collapse: collapse;">
    <tr>
      <td align="center" style="padding: 40px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 520px; width: 100%; border-collapse: separate; background-color: #FFFFFF; border: 1px solid #E4E4E7; border-radius: 14px;">
          <tr>
            <td style="padding: 36px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; border-bottom: 1px solid #F0F0F2;">
                <tr>
                  <td style="padding-bottom: 20px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse;">
                      <tr>
                        ${logoHtml}
                        <td style="vertical-align: middle; font-family: ${SANS_FONT}; font-size: 15px; font-weight: 600; line-height: 20px; color: #14161B; letter-spacing: -0.01em;">
                          ${escapeHtml(workspaceName)}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
              <div style="padding-top: 24px;">
                ${params.bodyHtml}
              </div>
            </td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 520px; width: 100%; border-collapse: collapse;">
          <tr>
            <td align="center" style="padding: 18px 16px 0 16px; font-family: ${SANS_FONT}; font-size: 12px; line-height: 18px; color: #63636B;">
              <div>${escapeHtml(workspaceName)} · ${escapeHtml(tagline)}</div>
              ${footerLinkHtml ? `<div style="margin-top: 4px;">${footerLinkHtml}</div>` : ""}
              <div style="margin-top: 6px; color: #8A8A93;">이 메일은 발신 전용으로 자동 발송되었습니다.</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * 워크스페이스 브랜딩을 반영한 HTML·평문 쌍 이메일 템플릿을 렌더링합니다.
 * 주요 메일 클라이언트의 CSS 제한을 고려해 테이블 레이아웃과 인라인 스타일만 사용합니다.
 */
export function renderMailTemplate(
  payload: MailTemplatePayload,
  brand: MailBrandContext,
): RenderedMailTemplate {
  const workspaceName = brand.workspaceName.trim() || "Cowork";
  const accentColor = resolveAccentColor(brand.themeColor);

  switch (payload.kind) {
    case "invitation": {
      const subject = `[${workspaceName}] ${payload.inviterName}님이 워크스페이스에 초대했습니다`;
      const preheader = `${payload.inviterName}님이 ${workspaceName} 워크스페이스에 초대했습니다.`;
      const expiresText = formatKoreanDateTime(payload.expiresAt);
      const safeInviteUrl = sanitizeHttpUrl(payload.inviteUrl);

      const metaRows: Array<{ label: string; value: string; mono?: boolean }> = [
        { label: "초대 대상", value: payload.recipientEmail, mono: true },
      ];
      if (payload.roleName?.trim()) {
        metaRows.push({ label: "배정 역할", value: payload.roleName.trim() });
      }
      if (payload.teamName?.trim()) {
        metaRows.push({ label: "배정 팀", value: payload.teamName.trim() });
      }
      metaRows.push({ label: "만료 일시", value: expiresText });

      const buttonHtml = safeInviteUrl
        ? renderPrimaryButton("초대 수락하고 시작하기", safeInviteUrl, accentColor)
        : "";
      const fallbackBoxHtml = safeInviteUrl
        ? `<div style="margin-top: 24px; padding-top: 20px; border-top: 1px solid #F0F0F2;">
            <p style="margin: 0 0 8px 0; font-family: ${SANS_FONT}; font-size: 12px; line-height: 18px; color: #63636B;">
              버튼이 열리지 않으면 아래 주소를 브라우저에 직접 붙여 넣어 주세요.
            </p>
            <div style="padding: 10px 12px; background-color: #F4F4F5; border: 1px solid #E4E4E7; border-radius: 8px; font-family: ${MONO_FONT}; font-size: 12px; line-height: 18px; color: #14161B; word-break: break-all;">
              ${escapeHtml(safeInviteUrl)}
            </div>
          </div>`
        : "";

      const bodyHtml = `
        <h1 style="margin: 0; font-family: ${SANS_FONT}; font-size: 20px; font-weight: 600; line-height: 28px; letter-spacing: -0.02em; color: #14161B;">
          ${escapeHtml(workspaceName)}에 초대되었습니다
        </h1>
        <p style="margin: 10px 0 20px 0; font-family: ${SANS_FONT}; font-size: 14px; line-height: 22px; color: #3F3F46;">
          <strong>${escapeHtml(payload.inviterName)}</strong>님이 회원님을 <strong>${escapeHtml(workspaceName)}</strong> 워크스페이스에 초대했습니다. 아래 버튼을 눌러 계정을 활성화하세요.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: separate; background-color: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 10px;">
          ${renderMetaRows(metaRows)}
        </table>
        ${buttonHtml}
        ${fallbackBoxHtml}
        <p style="margin: 20px 0 0 0; font-family: ${SANS_FONT}; font-size: 12px; line-height: 18px; color: #63636B;">
          본인이 예상하지 못한 초대라면 이 메일을 무시해 주세요. 초대 링크는 만료 전까지 1회만 사용할 수 있습니다.
        </p>`;

      const textLines = [
        `${payload.inviterName}님이 ${workspaceName} 워크스페이스에 초대했습니다.`,
        "",
        `- 초대 대상: ${payload.recipientEmail}`,
        ...(payload.roleName?.trim() ? [`- 배정 역할: ${payload.roleName.trim()}`] : []),
        ...(payload.teamName?.trim() ? [`- 배정 팀: ${payload.teamName.trim()}`] : []),
        `- 만료 일시: ${expiresText}`,
        "",
        ...(safeInviteUrl ? ["아래 링크에서 계정을 활성화하세요:", safeInviteUrl, ""] : []),
        "본인이 예상하지 못한 초대라면 이 메일을 무시해 주세요.",
      ];

      return {
        subject,
        fromName: workspaceName,
        text: textLines.join("\n"),
        html: wrapLayout({ brand, title: subject, preheader, bodyHtml }),
      };
    }

    case "login_otp": {
      const subject = `[${workspaceName}] 로그인 인증 코드: ${payload.code}`;
      const preheader = `인증 코드 ${payload.code} (${payload.expiresInMinutes}분 내 입력)`;

      const bodyHtml = `
        <h1 style="margin: 0; font-family: ${SANS_FONT}; font-size: 20px; font-weight: 600; line-height: 28px; letter-spacing: -0.02em; color: #14161B;">
          로그인 인증 코드를 입력해 주세요
        </h1>
        <p style="margin: 10px 0 22px 0; font-family: ${SANS_FONT}; font-size: 14px; line-height: 22px; color: #3F3F46;">
          ${escapeHtml(workspaceName)} 로그인 2단계 인증을 완료하려면 아래 6자리 코드를 입력 화면에 입력해 주세요.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: separate; background-color: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 10px;">
          <tr>
            <td align="center" style="padding: 24px 16px;">
              <div style="font-family: ${MONO_FONT}; font-size: 32px; font-weight: 700; line-height: 40px; letter-spacing: 0.28em; padding-left: 0.28em; color: #14161B;">
                ${escapeHtml(payload.code)}
              </div>
              <div style="margin-top: 10px; font-family: ${SANS_FONT}; font-size: 12.5px; line-height: 18px; color: #63636B;">
                유효 시간: ${payload.expiresInMinutes}분 · 1회용 코드
              </div>
            </td>
          </tr>
        </table>
        <p style="margin: 22px 0 0 0; font-family: ${SANS_FONT}; font-size: 12.5px; line-height: 19px; color: #63636B;">
          본인이 로그인을 시도하지 않았다면 이 메일을 무시하고 비밀번호를 변경해 주세요. 인증 코드는 다른 사람에게 절대 공유하지 마세요.
        </p>`;

      const text = [
        `${workspaceName} 로그인 2단계 인증 코드입니다.`,
        "",
        `인증 코드: ${payload.code}`,
        `유효 시간: ${payload.expiresInMinutes}분 (1회용)`,
        "",
        "본인이 로그인을 시도하지 않았다면 이 메일을 무시하고 비밀번호를 변경해 주세요.",
      ].join("\n");

      return {
        subject,
        fromName: workspaceName,
        text,
        html: wrapLayout({ brand, title: subject, preheader, bodyHtml }),
      };
    }

    case "smtp_test": {
      const subject = `[${workspaceName}] 메일 서버 연결 테스트`;
      const preheader = `${workspaceName}의 메일 발송 설정이 정상 연결되었습니다.`;
      const sentAtText = formatKoreanDateTime(payload.sentAt);
      const safePublicUrl = sanitizeHttpUrl(brand.publicUrl);

      const metaRows: Array<{ label: string; value: string; mono?: boolean }> = [
        { label: "워크스페이스", value: workspaceName },
        { label: "수신 주소", value: payload.recipientEmail, mono: true },
        { label: "발송 시각", value: sentAtText },
      ];

      const buttonHtml = safePublicUrl
        ? renderPrimaryButton("워크스페이스 열기", safePublicUrl, accentColor)
        : "";

      const bodyHtml = `
        <div style="display: inline-block; margin-bottom: 14px; padding: 4px 10px; background-color: #ECFDF3; border: 1px solid #BBF7D0; border-radius: 6px; font-family: ${SANS_FONT}; font-size: 12px; font-weight: 600; line-height: 16px; color: #157347;">
          연결 정상
        </div>
        <h1 style="margin: 0; font-family: ${SANS_FONT}; font-size: 20px; font-weight: 600; line-height: 28px; letter-spacing: -0.02em; color: #14161B;">
          메일 발송 설정이 정상 연결되었습니다
        </h1>
        <p style="margin: 10px 0 20px 0; font-family: ${SANS_FONT}; font-size: 14px; line-height: 22px; color: #3F3F46;">
          이제 ${escapeHtml(workspaceName)}에서 멤버 초대 메일과 로그인 2단계 인증 코드를 정상적으로 발송할 수 있습니다.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: separate; background-color: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 10px;">
          ${renderMetaRows(metaRows)}
        </table>
        ${buttonHtml}`;

      const text = [
        `${workspaceName} 메일 서버 연결 테스트입니다.`,
        "",
        "메일 발송 설정이 정상적으로 연결되었습니다.",
        `- 워크스페이스: ${workspaceName}`,
        `- 수신 주소: ${payload.recipientEmail}`,
        `- 발송 시각: ${sentAtText}`,
        ...(safePublicUrl ? ["", `워크스페이스: ${safePublicUrl}`] : []),
      ].join("\n");

      return {
        subject,
        fromName: workspaceName,
        text,
        html: wrapLayout({ brand, title: subject, preheader, bodyHtml }),
      };
    }
  }
}
