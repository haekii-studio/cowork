# Den 백엔드 구현 가이드 (NestJS 12 · Fastify 5 · Drizzle)

`server/` 작업 시 `backend-engineering` 스킬의 공통 원칙을 **NestJS 12 + Fastify 5 + Drizzle ORM + PostgreSQL 17 (`pgvector`)** 스택에 매핑하는 저장소 전용 규칙입니다.

## 1. 컨텍스트 경계와 폴더 분리 규칙

- **바운디드 컨텍스트 위치**: `server/src/modules/<context>/`
  - 루트(`index.ts`, `*.facade.ts`, `*.module.ts`): 다른 컨텍스트에 여는 공개 계약(`*Facade`, 공개 DTO, 확장 SPI)
  - `application/`: Fastify Controller, 트랜잭션 Service, `*.requests.ts`, `*.views.ts`, 읽기 전용 `*Query` 포트, `*ErrorCode`
  - `domain/`: 순수 애그리거트·정책·`*Repository` 포트 (**NestJS·Fastify·Drizzle·pg import 금지**)
  - `infrastructure/`: 애그리거트별 `drizzle-*.repository.ts`, `drizzle-*.query.ts`, 외부 Git/HTTP 어댑터, 부트스트랩 러너
- **다중 애그리거트·기능 분리**:
  - `domain/`에 애그리거트가 2개 이상이면 `domain/<aggregate>/` 하위 폴더로 나누고, 각 애그리거트의 `*Repository`를 같은 폴더에 둡니다(`identity`: `user/`·`token/`·`project/`, `catalog`: `item/`·`feed-source/`).
  - `application/`에 Controller/Service 쌍이 2개 이상이면 `application/<feature>/` 하위 폴더로 분리하고, 컨텍스트 공용 파일(`*.error-code.ts`, `*.query.ts`, `*.views.ts`, `*.facade.impl.ts`)만 루트에 남깁니다.
  - 같은 컨텍스트의 Service끼리 직접 주입하지 않고 필요한 `Repository`/`Query` 포트를 조합합니다.
- **명시적 `@Inject(...)` 필수**: `tsx`와 `vitest`는 `emitDecoratorMetadata`를 생략하므로, 생성자에 주입하는 모든 토큰·서비스 클래스에 `@Inject(TokenOrClass)`를 명시합니다.

## 2. 선언적 DTO · 제어된 가변 도메인 모델 · 경계 자동 검증

- **Zod 4 선언적 DTO (`*.requests.ts` / `*.views.ts`)**:
  - Controller·Service 상단에 인라인 `z.object(...)`나 요청/응답 인터페이스를 선언하지 않습니다.
  - `shared/web/zod-validation.ts`의 `createZodDto`로 요청 DTO 클래스를 정의하고, 컨트롤러에서는 `@ValidatedBody(Dto)` / `@ValidatedQuery(Dto)`로 입력 검증과 Zod 4 `z.toJSONSchema()` 기반 OpenAPI 명세를 동시에 등록합니다.
- **제어된 가변 도메인 모델 (`EntityData<T>` + `readonly` + `create` / `reconstitute`)**:
  - 도메인 파일명에 `.entity.ts`·`.vo.ts`·`.dto.ts` 기술 접미사를 쓰지 않습니다(`user.ts`, `project.ts`, `ontology-node.ts`, `catalog-item.ts`).
  - `private readonly props` + 기계적 1:1 `get` 래퍼 + `toSnapshot()` 대신 `shared/domain/entity-data.ts`의 `EntityData<T>`를 사용해 필드를 1회만 `readonly`로 선언합니다.
  - `static create()`(불변식 검증)와 `static reconstitute()`(복원)로 진입점을 고정하고, 외부 직접 수정은 `readonly`로 차단하며, 상태 변경은 의도 메서드(`update()`, `revoke()`, `softDelete()`) 내부의 `private assign()`으로만 수행합니다.
- **클래스 파일 규율 (1파일 1클래스 · 클래스 최우선)**:
  - `modules/`의 클래스 파일(`*.requests.ts` 제외)은 1파일 1클래스를 원칙으로 하며, 클래스 전용 상수·헬퍼는 내부 `static` / `private static`으로 응집합니다.
  - 데코레이터(`auth.decorators.ts`)·공개 계약(`*.facade.ts`)·보조 컨트롤러(`well-known-skills.controller.ts`)처럼 역할이 다른 요소는 별도 파일로 분리하고, 클래스와 1:1인 보조 `type`/`interface`는 클래스 아래에 배치합니다.
- **경계 자동 검증**: `pnpm test` 시 `test/architecture-boundary.spec.ts`가 `domain/` 순수성, `shared/` 고립, 타 컨텍스트 내부 경로 참조 금지, 비순환 의존, 도메인 파일명 접미사 금지, Controller/Service 인라인 `z.object` 금지, Service 간 직접 import 금지, `modules/` 클래스 파일 규율(AST 검사)을 자동 검증합니다.

## 3. Fastify 5 · Streamable HTTP MCP · 예외 규약

- **전역 어댑터**: `@nestjs/platform-fastify` (Fastify 5) + `@fastify/cookie` + `@fastify/static`.
- **요청 추적**: `registerTraceIdHook`에서 모든 요청에 `traceId`를 발급해 `AsyncLocalStorage`와 `X-Trace-Id` 헤더에 기록합니다.
- **오류 응답**: `ProblemDetailsExceptionFilter`가 모든 예외를 RFC 9457(`application/problem+json`)로 통일합니다.
- **Remote MCP (`/mcp`)**: `@modelcontextprotocol/sdk`의 `StreamableHTTPServerTransport`에 넘기기 직전 `reply.hijack()`을 호출하고 `transport.handleRequest(req.raw, reply.raw, req.body)`로 위임합니다.

## 4. 데이터 접근과 마이그레이션

- **경량 CQRS**: 상태 변경은 `TxManager.inWriteTx` + `domain/*Repository`, 조회는 `TxManager.inReadTx` + `application/*Query`를 사용합니다.
- **버전 관리 SQL 마이그레이션**: `drizzle/0001_initial.sql`처럼 번호순 SQL 파일만 추가하며, 이미 적용된 파일은 수정하지 않습니다(`pnpm migrate`에서 SHA-256 체크섬 검증).
- **시크릿 실물 차단**: 온톨로지와 카탈로그 저장 경로 모두 `shared/domain/secret-scanner.ts`로 실물 토큰 유입을 차단합니다.
