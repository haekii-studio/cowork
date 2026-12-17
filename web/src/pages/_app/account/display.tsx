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
import { DenEmptyState } from "@/shared/ui/den-empty-state";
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
      description="Haekii UI 테마, 색 모드, 작업 공간 셸 프레임과 내장 자산 스타일을 즉시 전환합니다."
    >
      <SettingsSection title="테마 · 색 모드">
        <SettingsRow
          label="Haekii UI 테마"
          description="Modern(드로잉) · Retro(8비트 픽셀) · Soft(모던 3D) 스타일과 일러스트가 함께 바뀝니다."
          control={
            <SegmentedControl
              label="Haekii UI 테마"
              size="s"
              value={theme}
              onValueChange={(value) => setTheme(value as DenTheme)}
              options={[
                { value: "modern", label: "Modern" },
                { value: "retro", label: "Retro" },
                { value: "soft", label: "Soft" },
              ]}
            />
          }
        />
        <SettingsRow
          label="색 모드"
          description="시스템 설정을 따르거나 라이트·다크 모드로 고정합니다."
          control={
            <SegmentedControl
              label="색 모드"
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

      <SettingsSection title="작업 공간 레이아웃">
        <SettingsRow
          label="셸 프레임"
          description="인셋은 본문 면을 둥근 카드로 띄우고, 분할은 경계선으로 화면 끝까지 채웁니다."
          control={
            <SegmentedControl
              label="셸 프레임"
              size="s"
              value={layout}
              onValueChange={(value) => setLayout(value as DenShellLayout)}
              options={[
                { value: "inset", label: "인셋" },
                { value: "split", label: "분할" },
              ]}
            />
          }
        />
        <SettingsRow
          label="화면 밀도 (배율)"
          description="루트 글꼴은 유지하고 컴포넌트 크기·간격만 비례 조절합니다."
          control={
            <SegmentedControl
              label="화면 배율"
              size="s"
              value={scale}
              onValueChange={(value) => setScale(value as DenScale)}
              options={[
                { value: "95", label: "95%" },
                { value: "100", label: "100%" },
                { value: "105", label: "105%" },
              ]}
            />
          }
        />
      </SettingsSection>

      <SettingsSection
        title="Haekii UI 내장 자산 미리보기"
        description="아바타 프리셋(36종)과 테마 연동 빈 상태 일러스트(45장)를 미리 확인합니다."
      >
        <SettingsRow
          label="기본 아바타 프리셋"
          description="이메일 시드 기반으로 외부 요청 없이 SVG 아바타를 생성합니다."
          control={
            <div className="den-row">
              <Avatar src={avatarSrc} name={user.displayName} size="s" color="brand" />
              <SegmentedControl
                label="아바타 프리셋 스타일"
                size="s"
                value={avatarStyle}
                onValueChange={(value) => setAvatarStyle(value as AvatarPresetStyle)}
                options={[
                  { value: "aura", label: "Aura" },
                  { value: "pastel", label: "Pastel" },
                  { value: "tile", label: "Tile" },
                ]}
              />
            </div>
          }
        />
        <div style={{ padding: "var(--hkui-sys-space-m) var(--hkui-sys-space-xs)" }}>
          <DenEmptyState
            kind="unselected"
            size="s"
            title={`현재 테마(${theme})의 빈 상태 일러스트`}
            description="테마를 바꾸면 drawing · modern-3d · pixel-8bit 스타일이 자동으로 맞춰집니다."
          />
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
