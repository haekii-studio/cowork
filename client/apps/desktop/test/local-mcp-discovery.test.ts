import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { discoverLocalMcpServers } from "../src/main/mcp/local-mcp-discovery.js";

test("discoverLocalMcpServers scans read-only, keeps env refs, clears literal secrets, merges duplicates", () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-mcp-scan-"));
  try {
    const claudePath = path.join(homeDir, ".claude.json");
    const claudeContent = `{
      // 주석 허용(JSONC)
      "mcpServers": {
        "github": {
          "command": "npx",
          "args": ["-y", "@modelcontextprotocol/server-github"],
          "env": {
            "GITHUB_TOKEN": "\${GITHUB_TOKEN}",
            "SECRET_LITERAL": "ghp_plain_secret_value",
          }
        },
        "legacy-sse": {
          "type": "sse",
          "url": "https://example.com/sse"
        }
      },
      "projects": {
        "/work/app": {
          "mcpServers": {
            "docs": {
              "url": "https://docs.example.com/mcp",
              "headers": {
                "Authorization": "Bearer \${DOCS_TOKEN}",
                "X-Api-Key": "literal-key",
              }
            }
          }
        }
      }
    }`;
    fs.writeFileSync(claudePath, claudeContent, "utf8");

    const codexDir = path.join(homeDir, ".codex");
    fs.mkdirSync(codexDir, { recursive: true });
    const codexPath = path.join(codexDir, "config.toml");
    const codexContent = `
[mcp_servers.codex_http]
url = "https://codex.example.com/mcp"
bearer_token_env_var = "CODEX_API_TOKEN"
`;
    fs.writeFileSync(codexPath, codexContent, "utf8");

    const agyDir = path.join(homeDir, ".gemini", "antigravity");
    fs.mkdirSync(agyDir, { recursive: true });
    const agyPath = path.join(agyDir, "mcp_config.json");
    fs.writeFileSync(
      agyPath,
      JSON.stringify({
        mcpServers: {
          github: {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-github"],
            env: {
              GITHUB_TOKEN: "${GITHUB_TOKEN}",
              SECRET_LITERAL: "another-literal",
            },
          },
        },
      }),
      "utf8",
    );

    const found = discoverLocalMcpServers({ homeDir, env: {} });
    assert.equal(found.length, 4);

    const github = found.find((s) => s.name === "github");
    assert.ok(github && github.transport?.type === "stdio");
    assert.equal(github.sources.length, 2); // Claude + Antigravity 병합
    const ghToken = github.transport.env.find((e) => e.name === "GITHUB_TOKEN");
    const ghSecret = github.transport.env.find((e) => e.name === "SECRET_LITERAL");
    assert.equal(ghToken?.value, "${GITHUB_TOKEN}");
    assert.equal(ghToken?.requiresInput, false);
    assert.equal(ghSecret?.value, "");
    assert.equal(ghSecret?.requiresInput, true);
    assert.equal(ghSecret?.sensitive, true);

    const sse = found.find((s) => s.name === "legacy-sse");
    assert.equal(sse?.unsupported, "sse");

    const docs = found.find((s) => s.name === "docs");
    assert.ok(docs && docs.transport?.type === "http");
    assert.equal(docs.transport.headers.find((h) => h.name === "Authorization")?.value, "Bearer ${DOCS_TOKEN}");
    assert.equal(docs.transport.headers.find((h) => h.name === "X-Api-Key")?.value, "");
    assert.equal(docs.transport.headers.find((h) => h.name === "X-Api-Key")?.requiresInput, true);

    const codexHttp = found.find((s) => s.name === "codex_http");
    assert.ok(codexHttp && codexHttp.transport?.type === "http");
    assert.equal(
      codexHttp.transport.headers.find((h) => h.name === "Authorization")?.value,
      "Bearer ${CODEX_API_TOKEN}",
    );

    // 원본 파일이 전혀 변경되지 않았는지 확인합니다.
    assert.equal(fs.readFileSync(claudePath, "utf8"), claudeContent);
    assert.equal(fs.readFileSync(codexPath, "utf8"), codexContent);
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test("discoverLocalMcpServers skips broken files gracefully", () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-mcp-broken-"));
  try {
    fs.writeFileSync(path.join(homeDir, ".claude.json"), "{ invalid json", "utf8");
    const agyDir = path.join(homeDir, ".gemini", "antigravity");
    fs.mkdirSync(agyDir, { recursive: true });
    fs.writeFileSync(
      path.join(agyDir, "mcp_config.json"),
      JSON.stringify({ mcpServers: { ok: { url: "https://ok.example.com/mcp" } } }),
      "utf8",
    );

    const found = discoverLocalMcpServers({ homeDir, env: {} });
    assert.equal(found.length, 1);
    assert.equal(found[0]?.name, "ok");
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});
