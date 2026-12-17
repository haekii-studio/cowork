import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "../app.module";
import { CreateCatalogItemRequest } from "../modules/catalog/application/item/catalog-item.requests";
import { CatalogItemService } from "../modules/catalog/application/item/catalog-item.service";
import { OntologyService } from "../modules/ontology/application/ontology.service";

/**
 * 오픈소스 데모·로컬 개발 확인용 가상 시드 데이터를 삽입합니다.
 * 사내 실제 기밀·도메인·키를 절대 포함하지 않습니다.
 */
const SAMPLE_INFRA_YAML = `
domains:
  - id: infra.domain.example
    domain: example.org
    provider: Cloudflare
    subdomain_rule: "<product>.example.org"
    status: verified

accounts:
  - id: infra.email.ops
    email: ops@example.org
    purpose: 공용 인프라 알림 및 도메인 관리
    status: verified

secrets:
  - id: secret.github-token
    env: GITHUB_TOKEN
    stored_in:
      - 1Password / Engineering Vault
    scope: 저장소 읽기 및 PR 자동화
    status: verified
`;

const SAMPLE_ROLES_YAML = `
roles:
  - id: role.platform-owner
    name: 플랫폼 오너
    email_ref: infra.email.ops
    approves:
      - 레이어 1 온톨로지 verified 승인
      - 승인 MCP 레지스트리 등록
    status: verified
`;

const SAMPLE_POLICIES_YAML = `
policies:
  - id: policy.no-secrets-in-git
    title: Git 저장소 및 온톨로지 실물 시크릿 금지
    scope: all-repos
    rule: 실제 API 키, 토큰, 비밀번호는 금고에만 보관하고 저장소와 온톨로지에는 환경변수 이름표만 기록합니다.
    status: verified
`;

const SAMPLE_PRODUCTS_YAML = `
products:
  - id: product.sample-app
    name: Sample App
    repo: example-org/sample-app
    visibility: public
    site: https://app.example.org
    hosting:
      site: Docker Compose
      dns: infra.domain.example
    owner: role.platform-owner
    policies:
      - policy.no-secrets-in-git
    status: verified
`;

const SAMPLE_GLOSSARY_YAML = `
terms:
  - id: glossary.layer-1
    term: 레이어 1
    meaning: 조직의 인프라, 시크릿 위치표, 제품, 정책, 역할, 용어집의 단일 진실 저장소입니다.
    aliases:
      - 온톨로지 DB
    status: verified
`;

async function main(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
    { logger: ["error", "warn"] },
  );

  try {
    const ontology = app.get(OntologyService);
    const catalog = app.get(CatalogItemService);

    const yamlResult = await ontology.importSeedYaml(
      [
        { filename: "map/infra.yaml", content: SAMPLE_INFRA_YAML },
        { filename: "map/roles.yaml", content: SAMPLE_ROLES_YAML },
        { filename: "map/policies.yaml", content: SAMPLE_POLICIES_YAML },
        { filename: "map/products.yaml", content: SAMPLE_PRODUCTS_YAML },
        { filename: "map/glossary.yaml", content: SAMPLE_GLOSSARY_YAML },
      ],
      null,
    );
    console.log(
      `[den:seed:sample] 레이어 1 시드 완료 — 생성 ${yamlResult.created}건, 갱신 ${yamlResult.updated}건`,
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
      console.log("[den:seed:sample] 샘플 스킬 생성 완료: skill.sample-repo-check");
    } catch {
      console.log("[den:seed:sample] 샘플 스킬이 이미 존재합니다.");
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
      console.log("[den:seed:sample] 샘플 MCP 생성 완료: mcp.github-sample");
    } catch {
      console.log("[den:seed:sample] 샘플 MCP가 이미 존재합니다.");
    }
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error("[den:seed:sample] 실패:", err);
  process.exit(1);
});
