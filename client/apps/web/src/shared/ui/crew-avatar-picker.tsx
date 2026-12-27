import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { SegmentedControl, Spinner, useToast } from "@haekii-studio/ui-react";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { coworkApi } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { BotAvatar } from "./bot-avatar";
import {
  AVATAR_COLOR_SWATCHES,
  AVATAR_STYLE_OPTIONS,
  getCrewAvatarSrc,
  getCrewMembers,
  isValidAvatarHex,
  normalizeAvatarColorHex,
  resolveAvatarBgTint,
  resolveAvatarBorderTint,
  type AvatarArtStyle,
  type CrewId,
} from "./crew-avatars";
import { Icon } from "./icon";
import { UserAvatar } from "./user-avatar";

const MAX_AVATAR_UPLOAD_BYTES = 3 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export interface CrewAvatarValue {
  member: string;
  style: AvatarArtStyle;
  bgColor: string;
  avatarUrl: string | null;
  dominantColor: string | null;
}

export interface CrewAvatarPickerProps {
  crew: CrewId;
  value: CrewAvatarValue;
  displayName?: string;
  onChange: (next: CrewAvatarValue) => void;
  /** 모달 등 좁은 영역에서는 패딩을 줄입니다. */
  compact?: boolean;
  className?: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("이미지 파일을 읽지 못했어요."));
      }
    };
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
}

/**
 * 팀 컬러·아이콘 피커와 동일한 디자인 언어의 통합 아바타 피커.
 * - 사용자: Bite Crew 5인(원형) / 에이전트: Glyph Crew 5인(둥근 정사각)
 * - 표현 방식: `피규어`(3D WebP) · `일러스트`(2D SVG)
 * - 배경색: 8색 원형 스워치 + 커스텀 컬러 휠 + HEX 직접 입력
 * - 이미지 업로드: 드래그&드롭 · 파일 선택 → 서버 CAS + WebP 변형 + 지배적 색상 자동 추출 및 초기화
 */
export function CrewAvatarPicker({
  crew,
  value,
  displayName,
  onChange,
  compact = false,
  className = "",
}: CrewAvatarPickerProps) {
  const toast = useToast();
  const isMobile = useIsMobile();
  const segmentSize = isMobile ? "m" : "s";
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const normalizedHex = normalizeAvatarColorHex(value.bgColor, crew === "glyph" ? "#7C5CE7" : "#2563EB");
  const [hexDraft, setHexDraft] = useState(normalizedHex);
  const [prevHex, setPrevHex] = useState(normalizedHex);

  if (prevHex !== normalizedHex) {
    setPrevHex(normalizedHex);
    setHexDraft(normalizedHex);
  }

  const members = getCrewMembers(crew);
  const isCustomPhoto = Boolean(value.avatarUrl);
  const activeMemberSlug =
    members.find((m) => m.slug === value.member)?.slug ?? members[0]!.slug;

  const handleUploadFile = async (file: File) => {
    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      toast.show({
        title: "PNG · JPG · WebP · GIF · AVIF 이미지만 올릴 수 있어요.",
        color: "danger",
      });
      return;
    }
    if (file.size > MAX_AVATAR_UPLOAD_BYTES) {
      toast.show({ title: "아바타 이미지는 최대 3MB까지 올릴 수 있어요.", color: "danger" });
      return;
    }
    setUploading(true);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const uploaded = await coworkApi.media.uploadAvatar({
        fileName: file.name || "avatar.png",
        mimeType: file.type.toLowerCase(),
        contentBase64,
      });
      onChange({
        ...value,
        avatarUrl: uploaded.thumbnailUrl || uploaded.url,
        dominantColor: uploaded.dominantColor,
      });
      toast.show({
        title: "프로필 이미지를 올렸어요.",
        description: uploaded.dominantColor
          ? "지배적 색상을 추출해 로딩 배경에 반영했어요."
          : undefined,
        color: "success",
      });
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "이미지 업로드에 실패했어요.",
        color: "danger",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void handleUploadFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void handleUploadFile(file);
  };

  const handleHexChange = (raw: string) => {
    const cleaned = raw.startsWith("#") ? raw : `#${raw}`;
    const trimmed = cleaned.slice(0, 7).toUpperCase();
    setHexDraft(trimmed);
    if (isValidAvatarHex(trimmed)) {
      onChange({ ...value, bgColor: trimmed });
    }
  };

  const renderPreview = (size: number) =>
    crew === "glyph" ? (
      <BotAvatar
        shape={activeMemberSlug}
        color={normalizedHex}
        avatarStyle={value.style}
        avatarUrl={value.avatarUrl}
        dominantColor={value.dominantColor}
        size={size >= 64 ? "l" : "xs"}
        name={displayName}
      />
    ) : (
      <UserAvatar
        member={activeMemberSlug}
        avatarStyle={value.style}
        bgColor={normalizedHex}
        avatarUrl={value.avatarUrl}
        dominantColor={value.dominantColor}
        size={size}
        name={displayName}
      />
    );

  return (
    <div
      className={`rounded-[14px] border border-surface bg-surface flex flex-col gap-3.5 ${
        compact ? "p-3.5" : "p-4"
      } ${className}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="sr-only"
        onChange={handleFileChange}
      />

      {/* 상단: 미리보기(드래그&드롭 업로드) + 표현 방식(피규어/일러스트) + 사진 업로드/초기화 */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center gap-4 rounded-[12px] p-3 transition-colors ${
          dragging ? "bg-brand-quiet ring-2 ring-brand" : "bg-surface-lowered/65"
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <div className="relative shrink-0 self-start sm:self-center">
          {renderPreview(72)}
          {uploading ? (
            <div
              className={`absolute inset-0 bg-surface/75 flex items-center justify-center ${
                crew === "glyph" ? "rounded-[18px]" : "rounded-full"
              }`}
              aria-label="이미지 업로드 중"
            >
              <Spinner size="s" />
            </div>
          ) : null}
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-normal">
              {crew === "glyph" ? "특수문자 크루" : "바이트 크루"} · 표현 스타일
            </span>
            <SegmentedControl
              label="아바타 표현 스타일"
              size={segmentSize}
              fit="content"
              value={value.style}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  style: next === "2d" ? "2d" : next === "pixel" ? "pixel" : "3d",
                  avatarUrl: null,
                  dominantColor: null,
                })
              }
              options={AVATAR_STYLE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.label,
              }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="cowork-btn-secondary h-8 px-3 text-[12px] inline-flex items-center gap-1.5"
            >
              <Icon name="upload" size={14} />
              <span>{isCustomPhoto ? "사진 변경" : "사진 업로드"}</span>
            </button>

            {isCustomPhoto ? (
              <>
                <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-field bg-surface text-[11.5px] text-quiet border border-surface/80">
                  {value.dominantColor ? (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                      style={{ backgroundColor: value.dominantColor }}
                      title={`지배적 색상 ${value.dominantColor}`}
                    />
                  ) : null}
                  <span className="truncate">
                    {value.dominantColor ? `대표색 ${value.dominantColor}` : "직접 올린 사진"}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() =>
                    onChange({
                      ...value,
                      avatarUrl: null,
                      dominantColor: null,
                    })
                  }
                  className="h-8 px-2.5 rounded-field text-[12px] font-medium text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors"
                >
                  기본 캐릭터로 초기화
                </button>
              </>
            ) : (
              <span className="text-[11.5px] text-quiet">
                PNG · JPG · WebP · 최대 3MB (끌어서 놓기 가능)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 배경색 (TeamAppearancePicker 동일 디자인: 8색 스워치 + 컬러 휠 + HEX) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-normal">배경색</span>
          <span className="text-[11.5px] text-quiet">
            {isCustomPhoto ? "캐릭터 선택 시 적용돼요" : "선택한 크루 배경에 바로 반영돼요"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center justify-between flex-1 gap-1.5">
            {AVATAR_COLOR_SWATCHES.map((swatch) => {
              const selected = swatch.solid.toUpperCase() === normalizedHex;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={`${swatch.label} 배경색`}
                  aria-pressed={selected}
                  onClick={() => onChange({ ...value, bgColor: swatch.solid })}
                  className="w-[24px] h-[24px] rounded-full inline-flex items-center justify-center shrink-0 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  style={{
                    backgroundColor: swatch.solid,
                    boxShadow: selected
                      ? `0 0 0 2px var(--hkui-sys-color-surface-default), 0 0 0 3.5px ${swatch.solid}`
                      : undefined,
                  }}
                >
                  {selected ? <Icon name="check" size={12} className="text-white" /> : null}
                </button>
              );
            })}
          </div>
          <div className="w-px h-4 bg-surface shrink-0" aria-hidden="true" />
          <label
            title="커스텀 배경색 선택"
            aria-label="커스텀 배경색 선택"
            className="cowork-color-wheel-dot relative w-[24px] h-[24px] rounded-full shrink-0 border border-black/10 hover:scale-105 transition-transform cursor-pointer overflow-hidden"
          >
            <input
              type="color"
              value={normalizedHex}
              onChange={(e) => onChange({ ...value, bgColor: e.target.value.toUpperCase() })}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </label>
        </div>

        <div className="flex items-center gap-2.5">
          <label className="flex items-center gap-1.5 h-8 px-2.5 rounded-field bg-surface-raised border border-surface/85 flex-1 min-w-0 focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20">
            <span className="text-[11px] font-medium text-quiet shrink-0">HEX</span>
            <input
              type="text"
              value={hexDraft}
              maxLength={7}
              onChange={(e) => handleHexChange(e.target.value)}
              onBlur={() => setHexDraft(normalizedHex)}
              className="w-full bg-transparent border-0 p-0 font-mono text-[12px] text-normal uppercase focus:ring-0 focus:outline-none"
            />
          </label>
          <span
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-selector text-[11.5px] font-medium shrink-0"
            style={{
              backgroundColor: resolveAvatarBgTint(normalizedHex),
              color: "var(--hkui-sys-color-text-normal)",
              border: `1px solid ${resolveAvatarBorderTint(normalizedHex)}`,
            }}
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: normalizedHex }}
              aria-hidden="true"
            />
            <span className="font-mono">{normalizedHex}</span>
          </span>
        </div>
      </div>

      <div className="h-px bg-[var(--hkui-sys-color-surface-border)]" />

      {/* 크루 5종 선택 그리드 (TeamAppearancePicker의 아이콘 그리드 자리) */}
      <div className="grid grid-cols-5 gap-1.5">
        {members.map((item) => {
          const active = !isCustomPhoto && activeMemberSlug === item.slug;
          const imgSrc = getCrewAvatarSrc(crew, item.slug, value.style);
          return (
            <button
              key={item.slug}
              type="button"
              aria-label={`${item.label} 캐릭터 선택`}
              aria-pressed={active}
              onClick={() =>
                onChange({
                  ...value,
                  member: item.slug,
                  avatarUrl: null,
                  dominantColor: null,
                })
              }
              className={`flex flex-col items-center gap-1.5 py-2 px-1 rounded-[10px] transition-colors ${
                active
                  ? "bg-surface-lowered ring-1.5 ring-brand"
                  : "hover:bg-surface-hover active:bg-surface-active"
              }`}
            >
              <span
                className={`w-10 h-10 inline-flex items-center justify-center overflow-hidden ${
                  crew === "glyph" ? "rounded-[10px]" : "rounded-full"
                }`}
                style={{
                  backgroundColor: resolveAvatarBgTint(normalizedHex),
                  border: `1px solid ${resolveAvatarBorderTint(normalizedHex)}`,
                }}
              >
                <img
                  src={imgSrc}
                  alt=""
                  draggable={false}
                  style={value.style === "pixel" ? { imageRendering: "pixelated" } : undefined}
                  className={
                    crew === "glyph"
                      ? "w-[78%] h-[78%] object-contain select-none"
                      : "w-[82%] h-[82%] object-contain select-none"
                  }
                />
              </span>
              <span
                className={`text-[11px] leading-3 truncate max-w-full ${
                  active ? "font-semibold text-normal" : "text-quiet"
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
