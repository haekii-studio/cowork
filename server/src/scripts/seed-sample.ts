import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "../app.module";
import { CreateCatalogItemRequest } from "../modules/catalog/application/item/catalog-item.requests";
import { CatalogItemService } from "../modules/catalog/application/item/catalog-item.service";
import { FEED_FACADE_TOKEN, type FeedFacade } from "../modules/feed";
import { FEED_QUERY, type FeedQuery } from "../modules/feed/application/feed.query";
import { ONTOLOGY_FACADE_TOKEN, type CreateOntologyEntityInput, type OntologyFacade } from "../modules/ontology";

/**
 * 오픈소스 데모·로컬 개발 확인용 가상 시드 데이터를 삽입합니다.
 * 사내 실제 기밀·도메인·키를 절대 포함하지 않습니다.
 */
const SAMPLE_ONTOLOGY_ENTITIES: ReadonlyArray<Omit<CreateOntologyEntityInput, "actorId" | "directApply" | "sourceChannel">> = [
  {
    entityKey: "infra.domain.example",
    domainGroup: "domains",
    attributes: {
      domain: "example.org",
      provider: "Cloudflare",
      subdomain_rule: "<product>.example.org",
    },
    status: "verified",
  },
  {
    entityKey: "infra.email.ops",
    domainGroup: "accounts",
    attributes: {
      email: "ops@example.org",
      purpose: "공용 인프라 알림 및 도메인 관리",
    },
    status: "verified",
  },
  {
    entityKey: "secret.github-token",
    domainGroup: "secrets",
    attributes: {
      env: "GITHUB_TOKEN",
      stored_in: ["1Password / Engineering Vault"],
      scope: "저장소 읽기 및 PR 자동화",
    },
    status: "verified",
  },
  {
    entityKey: "role.platform-owner",
    domainGroup: "roles",
    attributes: {
      name: "플랫폼 오너",
      email_ref: "infra.email.ops",
      approves: ["지식베이스 verified 승인", "승인 MCP 레지스트리 등록"],
    },
    status: "verified",
  },
  {
    entityKey: "policy.no-secrets-in-git",
    domainGroup: "policies",
    attributes: {
      title: "Git 저장소 및 지식베이스 실물 시크릿 금지",
      scope: "all-repos",
      rule: "실제 API 키, 토큰, 비밀번호는 금고에만 보관하고 저장소와 지식베이스에는 환경변수 이름표만 기록합니다.",
    },
    status: "verified",
  },
  {
    entityKey: "product.sample-app",
    domainGroup: "products",
    attributes: {
      name: "Sample App",
      repo: "example-org/sample-app",
      visibility: "public",
      site: "https://app.example.org",
      hosting: { site: "Docker Compose", dns: "infra.domain.example" },
      owner: "role.platform-owner",
      policies: ["policy.no-secrets-in-git"],
    },
    status: "verified",
  },
  {
    entityKey: "glossary.layer-1",
    domainGroup: "glossary",
    attributes: {
      term: "레이어 1",
      meaning: "조직의 인프라, 시크릿 위치표, 제품, 정책, 역할, 용어집의 단일 진실 저장소입니다.",
      aliases: ["지식베이스", "온톨로지 DB"],
    },
    status: "verified",
  },
];

async function main(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
    { logger: ["error", "warn"] },
  );

  try {
    const ontology = app.get<OntologyFacade>(ONTOLOGY_FACADE_TOKEN);
    const catalog = app.get(CatalogItemService);
    const feedFacade = app.get<FeedFacade>(FEED_FACADE_TOKEN);
    const feedQuery = app.get<FeedQuery>(FEED_QUERY);

    let created = 0;
    let skipped = 0;
    for (const item of SAMPLE_ONTOLOGY_ENTITIES) {
      const existing = await ontology.getEntityByKey(item.entityKey);
      if (existing) {
        skipped++;
        continue;
      }
      await ontology.createEntity({
        ...item,
        actorId: null,
        directApply: true,
        sourceChannel: "system",
      });
      created++;
    }
    console.log(
      `[fellow:seed:sample] 레이어 1 시드 완료 — 생성 ${created}건, 건너뜀 ${skipped}건`,
    );

    try {
      await catalog.createItem(
        CreateCatalogItemRequest.schema.parse({
          itemType: "skill",
          slug: "sample-repo-check",
          title: "샘플 저장소 점검 스킬",
          description: "저장소 PR 전 시크릿 유출 여부와 기본 정책 준수 상태를 점검합니다.",
          visibility: "public",
          audience: "dev",
          autonomy: "advisory",
          tier: "core",
          status: "verified",
          tags: ["security", "onboarding"],
          refs: ["policy.no-secrets-in-git", "product.sample-app"],
          contentBody: "# 샘플 저장소 점검 절차\n\n1. 커밋 전 시크릿 패턴을 검사합니다.\n2. 정책 준수 여부를 확인합니다.\n",
        }),
        null,
      );
      console.log("[fellow:seed:sample] 샘플 스킬 생성 완료: skill.sample-repo-check");
    } catch {
      console.log("[fellow:seed:sample] 샘플 스킬이 이미 존재합니다.");
    }

    try {
      await catalog.createItem(
        CreateCatalogItemRequest.schema.parse({
          itemType: "mcp",
          slug: "github-sample",
          title: "GitHub MCP (샘플)",
          description: "이슈와 Pull Request를 조회하는 승인 MCP 명세 예시입니다.",
          visibility: "org_private",
          audience: "dev",
          status: "verified",
          tags: ["git", "vcs"],
          spec: {
            transport: "stdio",
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-github"],
            env_refs: [{ env: "GITHUB_TOKEN", secret_ref: "secret.github-token" }],
            refs: ["product.sample-app"],
          },
        }),
        null,
      );
      console.log("[fellow:seed:sample] 샘플 MCP 생성 완료: mcp.github-sample");
    } catch {
      console.log("[fellow:seed:sample] 샘플 MCP가 이미 존재합니다.");
    }

    const existingFeed = await feedQuery.list({
      viewerUserId: "00000000-0000-4000-8000-000000000000",
      viewerIsAdmin: true,
      allowedProjectIds: [],
      size: 1,
    });
    if (existingFeed.items.length === 0) {
      await feedFacade.publishSystemPost({
        authorType: "agent",
        authorName: "온톨로지 감시 에이전트",
        authorHandle: "@ontology-guardian",
        authorAvatarStyle: "pastel",
        authorBadge: "스케줄러 에이전트",
        postKind: "agent_report",
        visibility: "org",
        title: "일일 레이어 1 · 레이어 2 정합성 점검 보고",
        body: [
          "오전 정기 점검에서 레이어 1 온톨로지 엔티티와 마켓스토어 카탈로그 참조 정합성을 확인했습니다.",
          "",
          "- 검증 완료 엔티티: `product.sample-app`, `infra.domain.example`, `policy.no-secrets-in-git`",
          "- 시크릿 실물 유출 패턴: 0건 (이상 없음)",
          "- 승인 대기 초안(`needs-review`): 현재 0건",
        ].join("\n"),
        entityRefs: ["product.sample-app", "infra.domain.example", "policy.no-secrets-in-git"],
        tags: ["daily-report", "governance", "layer-1"],
        pinned: true,
      });

      await feedFacade.publishSystemPost({
        authorType: "agent",
        authorName: "카탈로그 동기화 에이전트",
        authorHandle: "@catalog-sync",
        authorAvatarStyle: "tile",
        authorBadge: "에이전트",
        postKind: "agent_report",
        visibility: "org",
        title: "샘플 스킬 · 승인 MCP 카탈로그 등록 요약",
        body: [
          "개발자 온보딩용 기본 카탈로그 항목이 준비되었습니다.",
          "",
          "- 스킬: `skill.sample-repo-check` (저장소 PR 전 시크릿·정책 점검)",
          "- MCP 명세: `mcp.github-sample` (`GITHUB_TOKEN` 금고 참조 연결 완료)",
          "",
          "로컬 에이전트는 개발자 연동 메뉴에서 `.mcp.json`을 생성해 바로 연결할 수 있습니다.",
        ].join("\n"),
        entityRefs: ["secret.github-token", "product.sample-app"],
        tags: ["catalog", "mcp"],
      });

      await feedFacade.publishSystemPost({
        authorType: "system",
        authorName: "Fellow 워크스페이스",
        authorHandle: "@fellow-hq",
        authorAvatarStyle: "aura",
        authorBadge: "공지",
        postKind: "announcement",
        visibility: "org",
        title: "Fellow 피드 홈에 오신 것을 환영합니다",
        body: "스케줄러 에이전트의 정기 보고와 팀 소식, 온톨로지 변경 알림을 이 피드에서 한눈에 확인할 수 있습니다. 상단 글쓰기 버튼으로 팀원에게 소식을 공유하거나 이미지·링크 프리뷰·온톨로지 엔티티 참조를 첨부해 보세요.",
        entityRefs: ["glossary.layer-1"],
        tags: ["welcome", "feed"],
      });

      console.log("[fellow:seed:sample] 샘플 에이전트 보고 및 피드 공지 3건 생성 완료");
    } else {
      console.log("[fellow:seed:sample] 피드 게시물이 이미 존재해 샘플 피드 시드를 건너뜁니다.");
    }
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error("[fellow:seed:sample] 실패:", err);
  process.exit(1);
});
