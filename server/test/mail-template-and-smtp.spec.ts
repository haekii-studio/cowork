import net from "node:net";
import { describe, expect, it } from "vitest";
import { getEnv } from "../src/shared/config/env";
import { FixedClock } from "../src/shared/domain/clock";
import { renderMailTemplate, type MailBrandContext } from "../src/shared/mail/mail-template";
import {
  buildMimeMessage,
  encodeBase64Lines,
  encodeMimeHeaderValue,
} from "../src/shared/mail/mime-builder";
import { SmtpMailSender } from "../src/shared/mail/smtp-mail.sender";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";

const BASE_TIME = new Date("2026-12-29T07:00:00.000Z"); // 2026년 12월 29일 16:00 (KST)

const SAMPLE_BRAND: MailBrandContext = {
  workspaceName: "Acme Studio",
  tagline: "팀의 문서와 대화가 모이는 공간",
  themeColor: "#2563EB",
  publicUrl: "https://fellow.example.org",
  logoUrl: "https://fellow.example.org/api/v1/branding/assets/icon-192?v=3",
};

function decodeEncodedWords(headerValue: string): string {
  const unfolded = headerValue.replace(/\r?\n[ \t]+/g, "");
  return unfolded.replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g, (_m, b64: string) =>
    Buffer.from(b64, "base64").toString("utf8"),
  );
}

describe("renderMailTemplate", () => {
  it("초대 템플릿은 브랜딩·역할·팀·KST 만료일시·링크를 포함하고 평문 폴백을 반환한다", () => {
    const rendered = renderMailTemplate(
      {
        kind: "invitation",
        inviterName: "김민수",
        recipientEmail: "alice@example.org",
        inviteUrl: "https://fellow.example.org/invite/tok_sample_123",
        roleName: "관리자",
        teamName: "제품팀",
        expiresAt: BASE_TIME,
      },
      SAMPLE_BRAND,
    );

    expect(rendered.subject).toBe("[Acme Studio] 김민수님이 워크스페이스에 초대했습니다");
    expect(rendered.fromName).toBe("Acme Studio");
    expect(rendered.html).toContain(SAMPLE_BRAND.logoUrl!);
    expect(rendered.html).toContain("#2563EB");
    expect(rendered.html).toContain("alice@example.org");
    expect(rendered.html).toContain("관리자");
    expect(rendered.html).toContain("제품팀");
    expect(rendered.html).toContain("2026년 12월 29일 16:00 (KST)");
    expect(rendered.html).toContain("https://fellow.example.org/invite/tok_sample_123");
    expect(rendered.html).toContain("초대 수락하고 시작하기");
    expect(rendered.text).toContain("https://fellow.example.org/invite/tok_sample_123");
    expect(rendered.text).toContain("배정 역할: 관리자");
    expect(rendered.text).toContain("배정 팀: 제품팀");
  });

  it("초대 템플릿은 선택 필드(역할·팀)가 없으면 메타 행을 생략하고, 너무 밝은 테마색은 #14161B로 폴백한다", () => {
    const rendered = renderMailTemplate(
      {
        kind: "invitation",
        inviterName: "김민수",
        recipientEmail: "bob@example.org",
        inviteUrl: "https://fellow.example.org/invite/tok_456",
        roleName: null,
        teamName: undefined,
        expiresAt: BASE_TIME,
      },
      { ...SAMPLE_BRAND, themeColor: "#FFFFFF", logoUrl: null },
    );

    expect(rendered.html).not.toContain("배정 역할");
    expect(rendered.html).not.toContain("배정 팀");
    expect(rendered.html).not.toContain("<img ");
    expect(rendered.html).toContain("background-color: #14161B");
    expect(rendered.text).not.toContain("배정 역할");
    expect(rendered.text).not.toContain("배정 팀");
  });

  it("HTML 이스케이프와 javascript: URL 차단으로 XSS 주입을 방지한다", () => {
    const rendered = renderMailTemplate(
      {
        kind: "invitation",
        inviterName: '<script>alert("x")</script>',
        recipientEmail: "eve@example.org",
        inviteUrl: "javascript:alert(1)",
        expiresAt: BASE_TIME,
      },
      { ...SAMPLE_BRAND, workspaceName: "<b>Acme</b>", logoUrl: "javascript:alert(2)" },
    );

    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(rendered.html).toContain("&lt;b&gt;Acme&lt;/b&gt;");
    expect(rendered.html).not.toContain("javascript:");
    expect(rendered.html).not.toContain("<img ");
    expect(rendered.html).not.toContain("초대 수락하고 시작하기");
  });

  it("로그인 OTP 템플릿은 제목과 본문에 6자리 코드·유효 시간을 포함한다", () => {
    const rendered = renderMailTemplate(
      { kind: "login_otp", code: "482913", expiresInMinutes: 5 },
      SAMPLE_BRAND,
    );

    expect(rendered.subject).toBe("[Acme Studio] 로그인 인증 코드: 482913");
    expect(rendered.html).toContain("482913");
    expect(rendered.html).toContain("유효 시간: 5분");
    expect(rendered.html).toContain("1회용 코드");
    expect(rendered.text).toContain("인증 코드: 482913");
    expect(rendered.text).toContain("유효 시간: 5분");
  });

  it("SMTP 테스트 템플릿은 연결 정상 배지·수신 주소·KST 시각·워크스페이스 버튼을 포함한다", () => {
    const rendered = renderMailTemplate(
      { kind: "smtp_test", recipientEmail: "ops@example.org", sentAt: BASE_TIME },
      SAMPLE_BRAND,
    );

    expect(rendered.subject).toBe("[Acme Studio] 메일 서버 연결 테스트");
    expect(rendered.html).toContain("연결 정상");
    expect(rendered.html).toContain("ops@example.org");
    expect(rendered.html).toContain("2026년 12월 29일 16:00 (KST)");
    expect(rendered.html).toContain("워크스페이스 열기");
    expect(rendered.text).toContain("ops@example.org");
    expect(rendered.text).toContain("https://fellow.example.org");
  });
});

describe("mime-builder", () => {
  it("긴 한글 헤더를 코드포인트 경계에서 안전하게 분할해 왕복 복원할 수 있다", () => {
    const original = "[Acme Studio] 김민수님이 워크스페이스 협업 공간에 초대했습니다 — 환영합니다";
    const encoded = encodeMimeHeaderValue(original);
    expect(encoded).toContain("=?UTF-8?B?");
    expect(encoded).toContain("\r\n ");
    expect(decodeEncodedWords(encoded)).toBe(original);
  });

  it("Base64 본문을 76자 이하 행으로 줄바꿈한다", () => {
    const body = "한글과 영문이 섞인 긴 메일 본문입니다. ".repeat(20);
    const encoded = encodeBase64Lines(body);
    for (const line of encoded.split("\r\n")) {
      expect(line.length).toBeLessThanOrEqual(76);
    }
    expect(Buffer.from(encoded.replace(/\r\n/g, ""), "base64").toString("utf8")).toBe(body);
  });

  it("multipart/alternative MIME 메시지를 생성하고 CRLF 인젝션을 차단한다", () => {
    const mime = buildMimeMessage({
      fromAddress: "fellow@example.org",
      fromName: "에크미 스튜디오",
      to: "alice@example.org",
      subject: "[에크미 스튜디오] 테스트 메일",
      text: "평문 본문",
      html: "<p>HTML 본문</p>",
      date: BASE_TIME,
    });

    expect(mime).toContain("Content-Type: multipart/alternative; boundary=");
    expect(mime).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(mime).toContain("Content-Type: text/html; charset=UTF-8");
    expect(mime).toContain("Content-Transfer-Encoding: base64");
    expect(mime.indexOf("text/plain")).toBeLessThan(mime.indexOf("text/html"));

    const fromLine = mime.split("\r\n").find((l) => l.startsWith("From: ")) ?? "";
    expect(decodeEncodedWords(fromLine)).toBe("From: 에크미 스튜디오 <fellow@example.org>");

    expect(() =>
      buildMimeMessage({
        fromAddress: "fellow@example.org\r\nBcc: evil@example.org",
        to: "alice@example.org",
        subject: "test",
        text: "body",
        date: BASE_TIME,
      }),
    ).toThrow(/개행 문자/);
  });
});

describe("SmtpMailSender (목 SMTP 서버 통합)", () => {
  it("브랜딩 정보를 조회해 multipart/alternative 템플릿 메일을 AUTH LOGIN으로 전송한다", async () => {
    const commands: string[] = [];
    let dataBuffer = "";
    let inData = false;

    const server = net.createServer((socket) => {
      socket.write("220 mock.example.org ESMTP ready\r\n");
      let lineBuf = "";
      socket.on("data", (chunk) => {
        lineBuf += chunk.toString("utf8");
        if (inData) {
          const endIdx = lineBuf.indexOf("\r\n.\r\n");
          if (endIdx !== -1) {
            dataBuffer = lineBuf.slice(0, endIdx);
            lineBuf = lineBuf.slice(endIdx + 5);
            inData = false;
            socket.write("250 2.0.0 Ok: queued\r\n");
          }
          return;
        }
        let nlIdx: number;
        while ((nlIdx = lineBuf.indexOf("\r\n")) !== -1) {
          const line = lineBuf.slice(0, nlIdx);
          lineBuf = lineBuf.slice(nlIdx + 2);
          commands.push(line);
          if (line.startsWith("EHLO")) {
            socket.write("250-mock.example.org\r\n250 AUTH LOGIN\r\n");
          } else if (line === "AUTH LOGIN") {
            socket.write("334 VXNlcm5hbWU6\r\n");
          } else if (commands.length === 3) {
            socket.write("334 UGFzc3dvcmQ6\r\n");
          } else if (commands.length === 4) {
            socket.write("235 2.7.0 Authentication successful\r\n");
          } else if (line.startsWith("MAIL FROM:")) {
            socket.write("250 Ok\r\n");
          } else if (line.startsWith("RCPT TO:")) {
            socket.write("250 Ok\r\n");
          } else if (line === "DATA") {
            inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
            if (lineBuf.includes("\r\n.\r\n")) {
              const idx = lineBuf.indexOf("\r\n.\r\n");
              dataBuffer = lineBuf.slice(0, idx);
              lineBuf = lineBuf.slice(idx + 5);
              inData = false;
              socket.write("250 2.0.0 Ok: queued\r\n");
            }
            break;
          } else if (line === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          }
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      server.close();
      throw new Error("목 SMTP 포트를 확인할 수 없습니다.");
    }

    const env = getEnv();
    const encryptedPass = encryptSecret(
      "mock-smtp-password",
      env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET,
    );

    let selectCount = 0;
    const mockTx: TxManager = {
      inReadTx: async (fn) => fn(),
      inWriteTx: async (fn) => fn(),
      current: () =>
        ({
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => {
                  selectCount += 1;
                  if (selectCount === 1) {
                    return [
                      {
                        id: 1,
                        enabled: true,
                        requireEmailMfa: false,
                        host: "127.0.0.1",
                        port: addr.port,
                        secure: false,
                        username: "mailer",
                        passwordEncrypted: encryptedPass,
                        fromAddress: "fellow@example.org",
                      },
                    ];
                  }
                  return [
                    {
                      name: "Acme Studio",
                      tagline: "협업 테스트 공간",
                      themeColor: "#2563EB",
                      logoVersion: 2,
                      icon192File: "icon-192-abc.png",
                    },
                  ];
                },
              }),
            }),
          }),
        }) as unknown as ReturnType<TxManager["current"]>,
    };

    try {
      const sender = new SmtpMailSender(mockTx, new FixedClock(BASE_TIME));
      const result = await sender.send({
        to: "alice@example.org",
        subject: "fallback",
        text: "fallback",
        template: {
          kind: "login_otp",
          code: "739104",
          expiresInMinutes: 5,
        },
      });

      expect(result).toEqual({ delivered: true });
      expect(commands[0]).toBe("EHLO example.org");
      expect(commands[1]).toBe("AUTH LOGIN");
      expect(Buffer.from(commands[2]!, "base64").toString("utf8")).toBe("mailer");
      expect(Buffer.from(commands[3]!, "base64").toString("utf8")).toBe("mock-smtp-password");
      expect(commands[4]).toBe("MAIL FROM:<fellow@example.org>");
      expect(commands[5]).toBe("RCPT TO:<alice@example.org>");
      expect(commands[6]).toBe("DATA");
      expect(commands[7]).toBe("QUIT");
      expect(dataBuffer).toContain("multipart/alternative");

      const boundaryMatch = /boundary="([^"]+)"/.exec(dataBuffer);
      expect(boundaryMatch?.[1]).toBeTruthy();
      const parts = dataBuffer.split(`--${boundaryMatch![1]}`);
      expect(parts.length).toBeGreaterThanOrEqual(4);

      const textPartB64 = parts[1]!.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
      const htmlPartB64 = parts[2]!.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
      const decodedText = Buffer.from(textPartB64, "base64").toString("utf8");
      const decodedHtml = Buffer.from(htmlPartB64, "base64").toString("utf8");

      expect(decodedText).toContain("Acme Studio");
      expect(decodedText).toContain("739104");
      expect(decodedHtml).toContain("Acme Studio");
      expect(decodedHtml).toContain("739104");
      expect(decodedHtml).toContain("/api/v1/branding/assets/icon-192?v=2");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
