import fs from "node:fs";
import eslint from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// src/features 하위 슬라이스 목록을 읽어 슬라이스 간 깊은 import를 자동 차단합니다.
const featureSlices = fs
  .readdirSync(new URL("./src/features", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const featureBoundaryConfigs = featureSlices.map((slice) => {
  const otherSlices = featureSlices.filter((name) => name !== slice);
  const crossFeatureGroups = otherSlices.flatMap((other) => {
    // 코드 분할 예외: initLocalProvidersBridge가 초기 index 번들에 포함되므로,
    // messaging에서만 ComposerModelPicker UI를 직접 import해 초기 번들 유입을 막습니다.
    if (slice === "messaging" && other === "local-providers") {
      return [
        `@/features/${other}/*`,
        `@/features/${other}/**`,
        "!@/features/local-providers/composer-model-picker",
      ];
    }
    return [`@/features/${other}/*`, `@/features/${other}/**`];
  });

  return {
    files: [`src/features/${slice}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/app",
                "@/app/*",
                "@/app/**",
                "@/pages",
                "@/pages/*",
                "@/pages/**",
                "@/widgets",
                "@/widgets/*",
                "@/widgets/**",
              ],
              message:
                "FSD 레이어 경계 위반: features는 상위 레이어(app, pages, widgets)를 import할 수 없습니다.",
            },
            ...(crossFeatureGroups.length > 0
              ? [
                  {
                    group: crossFeatureGroups,
                    message:
                      "다른 feature 슬라이스의 내부 파일을 직접 import하지 말고 공개 API(@/features/<slice>)를 사용하세요.",
                  },
                ]
              : []),
          ],
        },
      ],
    },
  };
});

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "src/app/router/routeTree.gen.ts",
      "src/shared/ui/solar-icons.gen.ts",
    ],
  },
  {
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  // FSD v2.1 단방향 의존성 경계: app → pages → widgets → features → entities → shared
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/app",
                "@/app/*",
                "@/app/**",
                "@/pages",
                "@/pages/*",
                "@/pages/**",
                "@/widgets",
                "@/widgets/*",
                "@/widgets/**",
                "@/features",
                "@/features/*",
                "@/features/**",
                "@/entities",
                "@/entities/*",
                "@/entities/**",
              ],
              message:
                "FSD 레이어 경계 위반: shared는 상위 레이어(entities, features, widgets, pages, app)를 import할 수 없습니다.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/entities/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/app",
                "@/app/*",
                "@/app/**",
                "@/pages",
                "@/pages/*",
                "@/pages/**",
                "@/widgets",
                "@/widgets/*",
                "@/widgets/**",
                "@/features",
                "@/features/*",
                "@/features/**",
              ],
              message:
                "FSD 레이어 경계 위반: entities는 상위 레이어(features, widgets, pages, app)를 import할 수 없습니다.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/widgets/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/app",
                "@/app/*",
                "@/app/**",
                "@/pages",
                "@/pages/*",
                "@/pages/**",
              ],
              message:
                "FSD 레이어 경계 위반: widgets는 상위 레이어(pages, app)를 import할 수 없습니다.",
            },
          ],
        },
      ],
    },
  },
  // features 상위 레이어 금지 및 슬라이스 간 깊은 import 금지 (cross-feature는 @/features/<slice> 경유)
  ...featureBoundaryConfigs,
  // 웹 앱 전체에서 원시 폼/표/탭/토글 컨트롤 사용 자동 차단 (Haekii UI 사용 강제)
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      // 영구 허용 예외: 리치 텍스트 에디터 · 마크다운 렌더러 내부
      "src/shared/ui/rich-editor/**",
      "src/shared/ui/markdown/**",
      // 임시 레거시 예외(38개): Haekii UI 전환 완료 시 한 줄씩 제거합니다.
      "src/features/admin/admin-agent-create-modal.tsx",
      "src/features/admin/admin-llm-connect-modal.tsx",
      "src/features/admin/admin-member-invite-modal.tsx",
      "src/features/admin/admin-role-create-modal.tsx",
      "src/features/admin/admin-team-create-modal.tsx",
      "src/features/admin/team-appearance-picker.tsx",
      "src/features/admin/team-list-view.tsx",
      "src/features/feed/feed-post-card.tsx",
      "src/features/hosts/connect-host-view.tsx",
      "src/features/local-providers/add-provider-wizard-modal.tsx",
      "src/features/local-providers/composer-model-picker.tsx",
      "src/features/messaging/message-item-row.tsx",
      "src/features/messaging/new-room-dialog.tsx",
      "src/features/messaging/room-conversation-pane.tsx",
      "src/features/messaging/room-settings-modal.tsx",
      "src/features/messaging/room-side-panels.tsx",
      "src/features/workspace/inbox-panel.tsx",
      "src/features/workspace/user-dock.tsx",
      "src/pages/_app/account/notifications.tsx",
      "src/pages/_app/admin/agents.tsx",
      "src/pages/_app/admin/agents_.$botId.tsx",
      "src/pages/_app/admin/branding.tsx",
      "src/pages/_app/admin/members.tsx",
      "src/pages/_app/admin/messaging.tsx",
      "src/pages/_app/admin/roles.tsx",
      "src/pages/_app/admin/roles_.$roleId.tsx",
      "src/pages/_app/admin/storage.tsx",
      "src/pages/_app/admin/teams_.$teamId.tsx",
      "src/pages/_app/org.tsx",
      "src/pages/_app/search.tsx",
      "src/pages/invite/$token.tsx",
      "src/pages/login.tsx",
      "src/shared/ui/cowork-toggle.tsx",
      "src/shared/ui/crew-avatar-picker.tsx",
      "src/shared/ui/destructive-confirm-dialog.tsx",
      "src/shared/ui/layout/page.tsx",
      "src/shared/ui/table-controls.tsx",
      "src/widgets/app-shell/unified-top-bar.tsx",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='select']",
          message:
            "원시 <select> 대신 @haekii-studio/ui-react <Select> 또는 <Combobox>를 사용하세요.",
        },
        {
          selector: "JSXOpeningElement[name.name='textarea']",
          message: "원시 <textarea> 대신 @haekii-studio/ui-react <Textarea>를 사용하세요.",
        },
        {
          selector:
            "JSXOpeningElement[name.name='input']:not(:has(JSXAttribute[name.name='type'][value.value=/^(file|hidden|color)$/]))",
          message:
            "원시 <input> 대신 @haekii-studio/ui-react <TextField>·<Checkbox>·<Switch>를 사용하세요.",
        },
        {
          selector: "JSXOpeningElement[name.name='table']",
          message: "원시 <table> 대신 @haekii-studio/ui-react <Table>을 사용하세요.",
        },
        {
          selector:
            "JSXOpeningElement[name.name='button']:has(JSXAttribute[name.name='role'][value.value='switch'])",
          message: "수제 role=\"switch\" 버튼 대신 @haekii-studio/ui-react <Switch>를 사용하세요.",
        },
        {
          selector: "JSXAttribute[name.name='role'][value.value='tablist']",
          message:
            "수동 role=\"tablist\" 대신 @haekii-studio/ui-react <Tabs> 또는 <SegmentedControl>을 사용하세요.",
        },
        {
          selector: "JSXAttribute[name.name='role'][value.value='radiogroup']",
          message:
            "수동 role=\"radiogroup\" 대신 @haekii-studio/ui-react <SegmentedControl> 또는 <RadioGroup>을 사용하세요.",
        },
        {
          selector:
            "JSXOpeningElement[name.name='TextField']:has(JSXAttribute[name.name='type'][value.value=/^(date|time|datetime-local|month|week)$/])",
          message:
            "네이티브 date/time TextField 대신 @haekii-studio/ui-react <DatePicker> 또는 <TimePicker>를 사용하세요.",
        },
        {
          selector:
            "JSXOpeningElement[name.name='button']:has(JSXAttribute[name.name='aria-pressed'])",
          message:
            "원시 <button aria-pressed> 토글 대신 @haekii-studio/ui-react <Button>·<Switch>·<SegmentedControl>을 사용하세요.",
        },
        {
          selector:
            "JSXOpeningElement[name.name='button']:has(JSXAttribute[name.name='aria-current'][value.value='step'])",
          message:
            "원시 스텝 <button> 대신 @haekii-studio/ui-react <Tabs> 또는 <SegmentedControl>을 사용하세요.",
        },
      ],
    },
  },
);
