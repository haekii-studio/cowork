import fs from "node:fs";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

const GuardBaseSchema = z.object({
  id: z.string().min(1).optional(),
  description: z.string().optional(),
  guideOnFail: z.string().optional(),
});

export const GuardDefSchema = z.discriminatedUnion("type", [
  GuardBaseSchema.extend({
    type: z.literal("adrImmutable"),
    dir: z.string().min(1).optional(),
  }),
  GuardBaseSchema.extend({
    type: z.literal("specUpdated"),
    dir: z.string().min(1).optional(),
  }),
  GuardBaseSchema.extend({
    type: z.literal("fileExists"),
    path: z.string().min(1).optional(),
    paths: z.array(z.string().min(1)).optional(),
  }),
  GuardBaseSchema.extend({
    type: z.literal("command"),
    cmd: z.string().min(1),
  }),
  GuardBaseSchema.extend({
    type: z.literal("noSecretMatch"),
  }),
  GuardBaseSchema.extend({
    type: z.literal("evidenceRequired"),
    key: z.string().min(1),
  }),
]);

export const GuideRefSchema = z.union([
  z.string().min(1),
  z.object({
    file: z.string().min(1),
    whenChanged: z.array(z.string().min(1)).optional(),
  }),
]);

export const TemplateCopySchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

export const TransitionDefSchema = z.object({
  target: z.string().min(1),
  guards: z.array(GuardDefSchema).optional(),
  description: z.string().optional(),
});

export const FlowStateDefSchema = z.object({
  description: z.string(),
  guides: z.array(GuideRefSchema).optional(),
  onEnter: z
    .object({
      copyTemplates: z.array(TemplateCopySchema).optional(),
    })
    .optional(),
  on: z.record(z.string(), TransitionDefSchema).optional(),
  guards: z.array(GuardDefSchema).optional(),
  type: z.literal("final").optional(),
});

export const FlowDefinitionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    version: z.string().min(1),
    initial: z.string().min(1),
    states: z.record(z.string(), FlowStateDefSchema),
  })
  .superRefine((flow, ctx) => {
    if (!(flow.initial in flow.states)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["initial"],
        message: `initial 상태 '${flow.initial}'가 states에 정의되지 않았습니다.`,
      });
    }
    for (const [stateName, stateDef] of Object.entries(flow.states)) {
      if (!stateDef.on) continue;
      for (const [eventName, transition] of Object.entries(stateDef.on)) {
        if (!(transition.target in flow.states)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["states", stateName, "on", eventName, "target"],
            message: `전이 대상 상태 '${transition.target}'가 states에 정의되지 않았습니다.`,
          });
        }
      }
    }
  });

export type GuardDef = z.infer<typeof GuardDefSchema>;
export type GuideRef = z.infer<typeof GuideRefSchema>;
export type TemplateCopyDef = z.infer<typeof TemplateCopySchema>;
export type TransitionDef = z.infer<typeof TransitionDefSchema>;
export type FlowStateDef = z.infer<typeof FlowStateDefSchema>;
export type FlowDefinition = z.infer<typeof FlowDefinitionSchema>;

/**
 * `flow.yml` 파일을 파싱하고 스키마 검증된 `FlowDefinition`을 반환한다.
 */
export function loadFlowDefinition(flowPath: string): FlowDefinition {
  const raw = fs.readFileSync(flowPath, "utf8");
  const parsed = parseYaml(raw);
  const result = FlowDefinitionSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`flow.yml 검증 실패 (${flowPath}): ${issues}`);
  }
  return result.data;
}
