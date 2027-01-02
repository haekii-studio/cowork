import { describe, expect, it } from "vitest";
import {
  parsePluginRepoBundle,
  parsePublicIndexManifest,
} from "../src/modules/catalog/domain/git-connection/plugin-repo-manifest.policy";

describe("ADR-0021 .fellow-plugin/* exclusive plugin-repo-manifest.policy", () => {
  it(".fellow-plugin/plugin.json + app 중첩 블록 + skills + .mcp.json + 상대 로고 경로를 파싱한다", () => {
    const bundle = parsePluginRepoBundle({
      commitSha: "abc1234",
      repoFullName: "acme/design-tools",
      defaultBranch: "main",
      webUrl: "https://github.com/acme/design-tools",
      pluginJsonFiles: [
        {
          path: ".fellow-plugin/plugin.json",
          content: JSON.stringify({
            slug: "design-workspace",
            title: "디자인 워크스페이스",
            description: "디자인 시스템 도구",
            version: "1.2.0",
            category: "collab",
            logo: "./assets/logo.svg",
            tags: ["Design", "UI"],
            app: {
              launchUrl: "https://design.example.com/app",
              authMode: "oauth",
              requestedScopes: ["identity:read", "files:read"],
              browserPermissions: ["microphone"],
            },
          }),
        },
      ],
      mcpJsonFiles: [
        {
          path: ".mcp.json",
          content: JSON.stringify({
            mcpServers: {
              remote_http: {
                type: "http",
                url: "https://design.example.com/mcp",
                headers: { Authorization: "Bearer ${DESIGN_TOKEN}" },
              },
              remote_sse: {
                type: "sse",
                url: "https://design.example.com/sse",
              },
              local_only: {
                type: "stdio",
                command: "npx",
                args: ["-y", "@example/local-mcp"],
              },
            },
          }),
        },
      ],
      skills: [
        {
          slug: "token-audit",
          sourcePath: ".agents/skills/token-audit/SKILL.md",
          rawSkillMd: [
            "---",
            "title: 토큰 점검",
            "description: 디자인 토큰 누락 점검",
            "requires:",
            "  - filesystem",
            "---",
            "# 토큰 점검 가이드",
          ].join("\n"),
          files: [
            {
              relPath: "references/checklist.md",
              buffer: Buffer.from("- 대비 4.5:1 확인\n", "utf8"),
              executable: false,
            },
          ],
        },
      ],
    });

    expect(bundle.plugins).toHaveLength(1);
    const plugin = bundle.plugins[0]!;
    expect(plugin.slug).toBe("design-workspace");
    expect(plugin.title).toBe("디자인 워크스페이스");
    expect(plugin.version).toBe("1.2.0");
    expect(plugin.category).toBe("collab");
    expect(plugin.logoRef).toEqual({ kind: "file", path: "assets/logo.svg" });
    expect(plugin.iconUrl).toBeNull();
    expect(plugin.launchUrl).toBe("https://design.example.com/app");
    expect(plugin.authMode).toBe("oauth");
    expect(plugin.requestedScopes).toEqual(["identity:read", "files:read"]);
    expect(plugin.browserPermissions).toEqual(["microphone"]);
    expect(plugin.capabilities).toEqual(expect.arrayContaining(["ui", "mcp", "skill"]));

    expect(plugin.skills).toHaveLength(1);
    expect(plugin.skills[0]?.requires).toEqual(["filesystem"]);
    expect(plugin.skills[0]?.files).toHaveLength(1);

    expect(plugin.mcpServers.map((s) => s.serverKey)).toEqual(["remote_http", "remote_sse"]);
    expect(
      bundle.diagnostics.some((d) => d.severity === "info" && d.code === "MCP_STDIO_IGNORED"),
    ).toBe(true);
    expect(bundle.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("logo 필드 생략 시 .fellow-plugin/logo.{png,svg,...}를 자동 감지하고 상위 경로 탈출은 차단한다", () => {
    const autoDetected = parsePluginRepoBundle({
      commitSha: "logo001",
      repoFullName: "acme/auto-logo",
      defaultBranch: "main",
      webUrl: "https://github.com/acme/auto-logo",
      pluginJsonFiles: [
        {
          path: ".fellow-plugin/plugin.json",
          content: JSON.stringify({ slug: "auto-logo", title: "자동 로고" }),
        },
      ],
      logoFiles: [
        {
          path: ".fellow-plugin/logo.png",
          buffer: Buffer.from("fake"),
          mimeType: "image/png",
        },
      ],
      skills: [],
    });
    expect(autoDetected.plugins[0]?.logoRef).toEqual({
      kind: "file",
      path: ".fellow-plugin/logo.png",
    });

    const escaped = parsePluginRepoBundle({
      commitSha: "logo002",
      repoFullName: "acme/escape-logo",
      defaultBranch: "main",
      webUrl: "https://github.com/acme/escape-logo",
      pluginJsonFiles: [
        {
          path: ".fellow-plugin/plugin.json",
          content: JSON.stringify({
            slug: "escape-logo",
            title: "탈출 시도",
            logo: "../../etc/passwd.png",
          }),
        },
      ],
      skills: [],
    });
    expect(escaped.plugins[0]?.logoRef).toBeNull();
    expect(
      escaped.diagnostics.some((d) => d.code === "PATH_TRAVERSAL_BLOCKED"),
    ).toBe(true);
  });

  it(".fellow-plugin/* 없는 저장소(.claude-plugin/ 또는 맨 스킬만 있는 저장소)는 0개와 NO_FELLOW_PLUGIN_MANIFEST를 반환한다", () => {
    const bundle = parsePluginRepoBundle({
      commitSha: "nonfellow",
      repoFullName: "acme/claude-only",
      defaultBranch: "main",
      webUrl: "https://github.com/acme/claude-only",
      pluginJsonFiles: [
        {
          path: ".claude-plugin/plugin.json",
          content: JSON.stringify({ name: "claude-only" }),
        },
      ],
      skills: [
        {
          slug: "bare-skill",
          sourcePath: ".agents/skills/bare-skill/SKILL.md",
          rawSkillMd: "# Bare",
          files: [],
        },
      ],
    });

    expect(bundle.plugins).toHaveLength(0);
    expect(bundle.detectedManifests).toHaveLength(0);
    expect(
      bundle.diagnostics.some((d) => d.code === "NO_FELLOW_PLUGIN_MANIFEST"),
    ).toBe(true);
  });

  it(".fellow-plugin/marketplace.json 1레포 = N플러그인을 파싱하고 { source: 'local', path } 및 .. 탈출 차단을 지원한다", () => {
    const bundle = parsePluginRepoBundle({
      commitSha: "def5678",
      repoFullName: "acme/plugin-pack",
      defaultBranch: "main",
      webUrl: "https://github.com/acme/plugin-pack",
      marketplaceJson: {
        path: ".fellow-plugin/marketplace.json",
        content: JSON.stringify({
          plugins: [
            { name: "alpha", source: "./plugins/alpha", description: "알파 플러그인" },
            {
              name: "beta",
              source: { source: "local", path: "./plugins/beta" },
              description: "베타 플러그인",
            },
            { name: "evil", source: "../outside-repo", description: "경로 탈출 시도" },
          ],
        }),
      },
      pluginJsonFiles: [
        {
          path: "plugins/alpha/.fellow-plugin/plugin.json",
          content: JSON.stringify({ slug: "alpha", title: "Alpha", version: "1.0.0" }),
        },
        {
          path: "plugins/beta/.fellow-plugin/plugin.json",
          content: JSON.stringify({
            slug: "beta",
            title: "Beta",
            version: "2.0.0",
            logo: "./assets/beta.png",
          }),
        },
      ],
      skills: [
        {
          slug: "alpha-skill",
          sourcePath: "plugins/alpha/.agents/skills/alpha-skill/SKILL.md",
          rawSkillMd: "# Alpha",
          files: [],
        },
      ],
    });

    expect(bundle.plugins.map((p) => p.slug)).toEqual(["alpha", "beta"]);
    expect(bundle.plugins[0]?.skills).toHaveLength(1);
    expect(bundle.plugins[1]?.logoRef).toEqual({
      kind: "file",
      path: "plugins/beta/assets/beta.png",
    });
    expect(
      bundle.diagnostics.some((d) => d.severity === "error" && d.code === "PATH_TRAVERSAL_BLOCKED"),
    ).toBe(true);
  });

  it("비밀키 패턴을 감지하면 원문을 노출하지 않고 해당 스킬·헤더를 차단한다", () => {
    const fakeGhToken = ["ghp", "1234567890abcdefghijklmnop"].join("_");
    const fakeApiKey = ["sk-ant-api03", "1234567890abcdefghijklmnop"].join("-");

    const bundle = parsePluginRepoBundle({
      commitSha: "sec9999",
      repoFullName: "acme/leaky",
      defaultBranch: "main",
      webUrl: "https://github.com/acme/leaky",
      pluginJsonFiles: [
        {
          path: ".fellow-plugin/plugin.json",
          content: JSON.stringify({ slug: "leaky", title: "Leaky" }),
        },
      ],
      mcpJsonFiles: [
        {
          path: ".mcp.json",
          content: JSON.stringify({
            mcpServers: {
              api: {
                type: "http",
                url: "https://api.example.com/mcp",
                headers: {
                  Authorization: `Bearer ${fakeGhToken}`,
                  "X-Safe": "${SAFE_ENV_VAR}",
                },
              },
            },
          }),
        },
      ],
      skills: [
        {
          slug: "leaky-skill",
          sourcePath: "skills/leaky-skill/SKILL.md",
          rawSkillMd: `API_KEY=${fakeApiKey}\n`,
          files: [],
        },
      ],
    });

    const plugin = bundle.plugins[0]!;
    expect(plugin.skills).toHaveLength(0);
    expect(plugin.mcpServers[0]?.headers).toEqual({ "X-Safe": "${SAFE_ENV_VAR}" });

    const serialized = JSON.stringify(bundle.diagnostics);
    expect(serialized).toContain("SECRET_DETECTED");
    expect(serialized).not.toContain(fakeGhToken);
    expect(serialized).not.toContain(fakeApiKey);
  });

  it("공개 인덱스 .fellow-plugin/marketplace.json에서 사설망·로컬·자격증명 URL을 차단하고 공개 HTTP(S)만 반환한다", () => {
    const parsed = parsePublicIndexManifest(
      JSON.stringify({
        plugins: [
          {
            slug: "public-kit",
            title: "공개 키트",
            repoUrl: "https://github.com/haekii-studio/public-kit",
            path: "plugins/kit",
            category: "dev",
          },
          {
            slug: "local-ssrf",
            repoUrl: "http://127.0.0.1:8080/internal",
          },
          {
            slug: "cred-url",
            repoUrl: "https://user:pass@github.com/org/repo",
          },
        ],
      }),
      ".fellow-plugin/marketplace.json",
    );

    expect(parsed.entries.map((e) => e.slug)).toEqual(["public-kit"]);
    expect(parsed.entries[0]?.path).toBe("plugins/kit");
    expect(
      parsed.diagnostics.filter((d) => d.code === "INDEX_REPO_URL_BLOCKED"),
    ).toHaveLength(2);
  });
});
