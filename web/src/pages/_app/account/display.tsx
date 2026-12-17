import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Avatar, SegmentedControl } from "@haekii-studio/ui-react";
import { avatarPresetDataUri, type AvatarPresetStyle } from "@haekii-studio/ui/assets/avatars";
import {
  useDenTheme,
  type DenColorScheme,
  type DenScale,
  type DenShellLayout,
  type DenTheme,
} from "@/app/providers/theme-store";
import { meQueryOptions } from "@/shared/api/den-api";
import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/account/display")({
  component: AccountDisplayPage,
});

function AccountDisplayPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const {
    theme,
    setTheme,
    scheme,
    setScheme,
    layout,
    setLayout,
    scale,
    setScale,
    avatarStyle,
    setAvatarStyle,
  } = useDenTheme();

  const avatarSrc = avatarPresetDataUri({ style: avatarStyle, seed: user.email });

  return (
    <SettingsPage
      crumbs={[
        { label: "내 계정", to: "/account" },
        { label: "화면 설정" },
      ]}
      description="테마, 밝기 모드, 화면 배치와 프로필 아이콘 스타일을 원하는 대로 맞출 수 있습니다."
    >
      <SettingsSection title="테마 · 화면 모드">
        <SettingsRow
          label="테마"
          description="전체적인 분위기와 아이콘·일러스트 스타일이 함께 바뀝니다."
          control={
            <SegmentedControl
              label="테마"
              size="s"
              value={theme}
              onValueChange={(value) => setTheme(value as DenTheme)}
              options={[
                { value: "modern", label: "모던" },
                { value: "retro", label: "레트로" },
                { value: "soft", label: "소프트" },
              ]}
            />
          }
        />
        <SettingsRow
          label="화면 모드"
          description="기기 설정을 따르거나 라이트·다크 모드로 고정합니다."
          control={
            <SegmentedControl
              label="화면 모드"
              size="s"
              value={scheme}
              onValueChange={(value) => setScheme(value as DenColorScheme)}
              options={[
                { value: "system", label: "시스템" },
                { value: "light", label: "라이트" },
                { value: "dark", label: "다크" },
              ]}
            />
          }
        />
      </SettingsSection>

      <SettingsSection title="화면 배치">
        <SettingsRow
          label="레이아웃"
          description="분할은 화면 끝까지 넓게 채우고, 카드형은 본문을 둥근 카드로 띄워 보여 줍니다."
          control={
            <SegmentedControl
              label="레이아웃"
              size="s"
              value={layout}
              onValueChange={(value) => setLayout(value as DenShellLayout)}
              options={[
                { value: "split", label: "분할" },
                { value: "inset", label: "카드형" },
              ]}
            />
          }
        />
        <SettingsRow
          label="화면 크기"
          description="버튼과 여백의 크기를 취향에 맞게 조절합니다."
          control={
            <SegmentedControl
              label="화면 크기"
              size="s"
              value={scale}
              onValueChange={(value) => setScale(value as DenScale)}
              options={[
                { value: "95", label: "작게" },
                { value: "100", label: "기본" },
                { value: "105", label: "크게" },
              ]}
            />
          }
        />
      </SettingsSection>

      <SettingsSection title="프로필 아이콘">
        <SettingsRow
          label="기본 캐릭터 스타일"
          description="내 프로필과 AI 비서에 쓰이는 기본 아바타 스타일을 고릅니다."
          control={
            <div className="den-row">
              <Avatar src={avatarSrc} name={user.displayName} size="s" color="brand" />
              <SegmentedControl
                label="캐릭터 스타일"
                size="s"
                value={avatarStyle}
                onValueChange={(value) => setAvatarStyle(value as AvatarPresetStyle)}
                options={[
                  { value: "aura", label: "오로라" },
                  { value: "pastel", label: "파스텔" },
                  { value: "tile", label: "타일" },
                ]}
              />
            </div>
          }
        />
      </SettingsSection>
    </SettingsPage>
  );
}
