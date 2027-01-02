import { describe, expect, it } from "vitest";
import { PluginSkill } from "../src/modules/catalog/domain/item/plugin-skill";
import { SkillEligibilityPolicy } from "../src/modules/catalog/domain/item/skill-eligibility.policy";

describe("ADR-0020: SkillEligibilityPolicy 및 PluginSkill.requires 파싱", () => {
  const fixedNow = new Date("2026-12-30T10:00:00.000Z");

  it("normalizeRequires는 소문자 트림·중복 제거·정렬·한글 제거·빈 배열 폴백을 보장한다", () => {
    expect(SkillEligibilityPolicy.normalizeRequires([])).toEqual(["none"]);
    expect(SkillEligibilityPolicy.normalizeRequires(undefined)).toEqual(["none"]);
    expect(SkillEligibilityPolicy.normalizeRequires(["한글토큰", "   "])).toEqual(["none"]);
    expect(
      SkillEligibilityPolicy.normalizeRequires([
        "GIT",
        " git ",
        "bin:GH",
        "none",
        "파일시스템",
        "env:GITHUB_TOKEN",
        "mcp:Cloudflare",
      ]),
    ).toEqual(["bin:gh", "env:github_token", "git", "mcp:cloudflare"]);
  });

  it("parseRequiresFromFrontmatter는 metadata.fellow.requires > metadata.cowork.requires > requires > metadata.openclaw.requires 우선순위로 파싱한다", () => {
    const fellowMd = [
      "---",
      "name: sample",
      "requires:",
      "  - filesystem",
      "metadata:",
      "  fellow:",
      "    requires:",
      "      - git",
      "      - bin:rg",
      "  cowork:",
      "    requires:",
      "      - bin:gh",
      "  openclaw:",
      "    requires:",
      "      bins: [node]",
      "---",
      "# Body",
    ].join("\n");
    expect(
      SkillEligibilityPolicy.parseRequiresFromFrontmatter(fellowMd, "universal", "sample"),
    ).toEqual(["bin:rg", "git"]);

    const coworkMd = [
      "---",
      "name: sample",
      "requires:",
      "  - filesystem",
      "metadata:",
      "  cowork:",
      "    requires:",
      "      - git",
      "      - bin:gh",
      "  openclaw:",
      "    requires:",
      "      bins: [node]",
      "---",
      "# Body",
    ].join("\n");
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter(coworkMd, "universal", "sample")).toEqual([
      "bin:gh",
      "git",
    ]);

    const openclawMd = [
      "---",
      "metadata:",
      "  openclaw:",
      "    requires:",
      "      bins: [gh]",
      "      env: [GITHUB_TOKEN]",
      "      mcp: [cloudflare]",
      "---",
      "# Body",
    ].join("\n");
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter(openclawMd, "workspace", "custom")).toEqual([
      "bin:gh",
      "env:github_token",
      "mcp:cloudflare",
    ]);

    // 명시적 빈 배열은 슬러그/런타임 기본값보다 우선해 ["none"]으로 처리된다.
    const explicitNoneMd = "---\nrequires: []\n---\n# Pure";
    expect(
      SkillEligibilityPolicy.parseRequiresFromFrontmatter(explicitNoneMd, "workspace", "vibe"),
    ).toEqual(["none"]);
  });

  it("프런트매터에 requires가 없으면 슬러그 기본값과 fallbackRuntime으로 폴백한다", () => {
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter("# No FM", "workspace", "erd-to-ddd")).toEqual([
      "none",
    ]);
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter("# No FM", "workspace", "issue-management")).toEqual([
      "bin:gh",
      "git",
    ]);
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter("# No FM", "workspace", "unknown-ws")).toEqual([
      "filesystem",
      "shell",
    ]);
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter("# No FM", "universal", "unknown-u")).toEqual([
      "none",
    ]);
    expect(SkillEligibilityPolicy.parseRequiresFromFrontmatter("---\n:bad yaml\n---\n#", "workspace", "unknown-ws")).toEqual([
      "filesystem",
      "shell",
    ]);
  });

  it("evaluateSkillEligibility와 PluginSkill create/update가 일관되게 동작한다", () => {
    const skill = PluginSkill.create({
      id: "ps-1",
      pluginItemId: "item-1",
      slug: "cf-helper",
      title: "CF 헬퍼",
      contentBody: "---\nrequires:\n  - mcp:cloudflare\n---\n# Cloudflare",
      now: fixedNow,
    });
    expect(skill.requires).toEqual(["mcp:cloudflare"]);

    expect(SkillEligibilityPolicy.evaluateSkillEligibility(skill.requires, ["fellow-core"])).toEqual({
      eligible: false,
      missing: ["mcp:cloudflare"],
    });
    expect(
      SkillEligibilityPolicy.evaluateSkillEligibility(skill.requires, [
        "fellow-core",
        "mcp:cloudflare",
      ]),
    ).toEqual({
      eligible: true,
      missing: [],
    });

    skill.update({ contentBody: "---\nrequires:\n  - none\n---\n# Updated" }, fixedNow);
    expect(skill.requires).toEqual(["none"]);
  });
});
