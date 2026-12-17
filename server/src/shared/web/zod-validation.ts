import { Body, Param, type PipeTransform, Query } from "@nestjs/common";
import { ApiBody, ApiParam, ApiQuery } from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { z, type ZodType } from "zod";
import { BusinessException } from "../error/business-exception";
import { CommonErrorCode } from "../error/error-code";

export interface ZodDtoClass<T = unknown> {
  readonly schema: ZodType<T>;
  new (): T;
}

/**
 * Zod 스키마를 값(검증·OpenAPI 추출용)과 TypeScript 타입으로 동시에 쓸 수 있는 DTO 클래스를 생성합니다.
 */
export function createZodDto<TSchema extends ZodType>(schema: TSchema) {
  abstract class ZodDto {
    static readonly schema = schema;
  }
  return ZodDto as unknown as (new () => z.output<TSchema>) & { readonly schema: TSchema };
}

export function parseOrThrow<Output>(schema: ZodType<Output>, raw: unknown): Output {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new BusinessException(
      CommonErrorCode.INVALID_REQUEST,
      "요청 입력 값이 유효하지 않습니다.",
      result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "input",
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    return parseOrThrow(this.schema, value);
  }
}

export function toOpenApiSchema(schema: ZodType): SchemaObject {
  const jsonSchema = z.toJSONSchema(schema, {
    target: "openapi-3.0",
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  return jsonSchema as SchemaObject;
}

/**
 * NestJS @Body 검증 파이프와 Swagger @ApiBody(Zod 4 JSON Schema) 등록을 한 번에 적용합니다.
 */
export function ValidatedBody<T>(dto: ZodDtoClass<T>): ParameterDecorator {
  const bodyDecorator = Body(new ZodValidationPipe(dto.schema));
  const openApiSchema = toOpenApiSchema(dto.schema);

  return (target, propertyKey, parameterIndex) => {
    bodyDecorator(target, propertyKey, parameterIndex);
    if (propertyKey !== undefined) {
      const descriptor = Object.getOwnPropertyDescriptor(target, propertyKey);
      if (descriptor) {
        ApiBody({ schema: openApiSchema })(target, propertyKey, descriptor);
      }
    }
  };
}

/**
 * NestJS @Query 검증 파이프와 Swagger @ApiQuery(각 쿼리 필드 자동 추출)를 한 번에 적용합니다.
 */
export function ValidatedQuery<T>(dto: ZodDtoClass<T>): ParameterDecorator {
  const queryDecorator = Query(new ZodValidationPipe(dto.schema));
  const openApiSchema = toOpenApiSchema(dto.schema);

  return (target, propertyKey, parameterIndex) => {
    queryDecorator(target, propertyKey, parameterIndex);
    if (propertyKey !== undefined && openApiSchema.properties) {
      const descriptor = Object.getOwnPropertyDescriptor(target, propertyKey);
      if (!descriptor) return;
      const requiredSet = new Set(openApiSchema.required ?? []);
      for (const [name, propSchema] of Object.entries(openApiSchema.properties)) {
        ApiQuery({
          name,
          required: requiredSet.has(name),
          schema: propSchema as SchemaObject,
        })(target, propertyKey, descriptor);
      }
    }
  };
}

/**
 * NestJS @Param 검증 파이프와 Swagger @ApiParam(Zod 4 JSON Schema) 등록을 한 번에 적용합니다.
 */
export function ValidatedParam<T>(name: string, schema: ZodType<T>): ParameterDecorator {
  const paramDecorator = Param(name, new ZodValidationPipe(schema));
  const openApiSchema = toOpenApiSchema(schema);

  return (target, propertyKey, parameterIndex) => {
    paramDecorator(target, propertyKey, parameterIndex);
    if (propertyKey !== undefined) {
      const descriptor = Object.getOwnPropertyDescriptor(target, propertyKey);
      if (descriptor) {
        ApiParam({
          name,
          required: true,
          schema: openApiSchema,
        })(target, propertyKey, descriptor);
      }
    }
  };
}

export function normalizeQueryList(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of list) {
    for (const part of String(entry).split(",")) {
      const trimmed = part.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
  }
  return result;
}
