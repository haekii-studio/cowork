import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Avatar, SegmentedControl, Switch } from "@haekii-studio/ui-react";
import { avatarPresetDataUri, type AvatarPresetStyle } from "@haekii-studio/ui/assets/avatars";
import {
  useDenTheme,
  type DenArtworkDitherStyle,
  type DenColorScheme,
  type DenScale,
  type DenShellLayout,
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
    scheme,
    setScheme,
    layout,
    setLayout,
    scale,
    setScale,
    avatarStyle,
    setAvatarStyle,
    artworkDitherStyle,
    setArtworkDitherStyle,
    artworkShimmer,
    setArtworkShimmer,
  } = useDenTheme();

  const avatarSrc = avatarPresetDataUri({ style: avatarStyle, seed: user.id });

  return (
    <SettingsPage
      crumbs={[
        { label: "내 계정", to: "/account" },
        { label: "화면 설정" },
      ]}
      description="밝기 모드, 화면 배치, 크기와 프로필 아이콘 스타일을 원하는 대로 맞출 수 있습니다."
    >
      <SettingsSection title="화면 모드">
        <SettingsRow
          label="화면 모드"
          description="기기 설정을 따르거나 라이트·다크 모드로 고정합니다."
          control={
            <SegmentedControl
              label="화면 모드"
              size="s"
              fit="content"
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
              fit="content"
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
              fit="content"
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

      <SettingsSection title="화면 효과">
        <SettingsRow
          label="아트워크 디더링 스타일"
          description="로그인과 마켓스토어 배경 아트워크의 풀컬러 디더링 쉐이더 질감을 고릅니다."
          control={
            <SegmentedControl
              label="아트워크 디더링 스타일"
              size="s"
              fit="content"
              value={artworkDitherStyle}
              onValueChange={(value) => setArtworkDitherStyle(value as DenArtworkDitherStyle)}
              options={[
                { value: "bayer", label: "베이어" },
                { value: "halftone", label: "컬러 도트" },
                { value: "palette", label: "10색 팔레트" },
              ]}
            />
          }
        />
        <SettingsRow
          label="배경 아트워크 물결 쉬머"
          description="로그인과 마켓스토어 디더링 아트워크에 천천히 빛이 흔들리는 미세 애니메이션을 켭니다. 기기의 모션 축소 설정이 켜져 있으면 자동으로 멈춥니다."
          control={
            <Switch
              size="m"
              checked={artworkShimmer}
              aria-label="배경 아트워크 물결 쉬머"
              onChange={(e) => setArtworkShimmer(e.target.checked)}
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
                fit="content"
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
