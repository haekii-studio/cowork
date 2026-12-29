import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { StorageDriver, WorkspaceStorageView } from "@/shared/api/types";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon, type IconName } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/admin/storage")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.storageSettings,
      queryFn: () => coworkApi.storage.get(),
    }),
  component: AdminStoragePage,
});

const STORAGE_DRIVERS: ReadonlyArray<{
  id: StorageDriver;
  title: string;
  badge?: string;
  desc: string;
  icon: IconName;
  configSub?: string;
}> = [
  {
    id: "local_cas",
    title: "로컬 스토리지",
    badge: "기본",
    desc: "서버 로컬 볼륨(/app/data/blobs)에 CAS 방식으로 저장해요.",
    icon: "server",
  },
  {
    id: "s3",
    title: "Amazon S3",
    desc: "AWS S3 버킷에 원본과 WebP 파생 이미지를 저장해요.",
    icon: "layers",
    configSub: "Amazon S3 버킷 정보와 IAM 액세스 키를 입력해요.",
  },
  {
    id: "r2",
    title: "Cloudflare R2",
    desc: "전송 비용 부담이 적은 S3 호환 오브젝트 스토리지",
    icon: "globe",
    configSub: "Cloudflare R2 버킷 정보와 액세스 키를 입력해요.",
  },
  {
    id: "custom",
    title: "S3 호환 (MinIO · 커스텀)",
    desc: "사내 MinIO나 직접 운영하는 S3 호환 스토리지를 연결해요.",
    icon: "server",
    configSub: "S3 호환 엔드포인트와 액세스 키를 입력해요.",
  },
];

/**
 * 4-WF / 4-WFM. 관리자 · 시스템 · 스토리지 (/admin/storage).
 */
function AdminStoragePage() {
  const storageQuery = useQuery({
    queryKey: coworkQueryKeys.storageSettings,
    queryFn: () => coworkApi.storage.get(),
  });

  if (storageQuery.isLoading || !storageQuery.data) {
    return (
      <SettingsPageFrame
        title="스토리지"
        description="첨부 파일과 이미지를 보관할 저장소를 선택하고 연결해요."
      >
        <div className="py-16 flex justify-center">
          <Spinner label="스토리지 설정 불러오는 중" />
        </div>
      </SettingsPageFrame>
    );
  }

  return (
    <AdminStorageEditor
      key={storageQuery.data.updatedAt}
      saved={storageQuery.data}
    />
  );
}

function AdminStorageEditor({ saved }: { saved: WorkspaceStorageView }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<WorkspaceStorageView>(saved);
  const [secretKey, setSecretKey] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const saveMutation = useMutation({
    mutationFn: () =>
      coworkApi.storage.update({
        driver: draft.driver,
        bucket: draft.bucket,
        region: draft.region,
        endpoint: draft.endpoint,
        accessKeyId: draft.accessKeyId,
        secretAccessKey: clearSecret ? null : secretKey.length > 0 ? secretKey : undefined,
        publicCdnUrl: draft.publicCdnUrl,
        pathStyle: draft.pathStyle,
      }),
    onSuccess: (nextSaved) => {
      queryClient.setQueryData(coworkQueryKeys.storageSettings, nextSaved);
      setDraft(nextSaved);
      setSecretKey("");
      setClearSecret(false);
      toast.show({ title: "스토리지 설정을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장에 실패했어요.",
        color: "danger",
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: () =>
      coworkApi.storage.test({
        driver: draft.driver,
        bucket: draft.bucket,
        region: draft.region,
        endpoint: draft.endpoint,
        accessKeyId: draft.accessKeyId,
        secretAccessKey: secretKey.length > 0 ? secretKey : undefined,
        pathStyle: draft.pathStyle,
      }),
    onSuccess: (res) => {
      setTestFeedback(res);
    },
    onError: (err) => {
      setTestFeedback({
        ok: false,
        message: err instanceof ProblemDetailsError ? err.message : "연결 테스트에 실패했어요.",
      });
    },
  });

  const isDirty =
    draft.driver !== saved.driver ||
    draft.bucket !== saved.bucket ||
    draft.region !== saved.region ||
    draft.endpoint !== saved.endpoint ||
    draft.accessKeyId !== saved.accessKeyId ||
    draft.publicCdnUrl !== saved.publicCdnUrl ||
    draft.pathStyle !== saved.pathStyle ||
    secretKey.length > 0 ||
    clearSecret;

  const isLocal = draft.driver === "local_cas";
  const activeDriver = STORAGE_DRIVERS.find((d) => d.id === draft.driver) ?? STORAGE_DRIVERS[0]!;
  const isConfigured =
    Boolean(saved.bucket.trim() && saved.endpoint.trim() && saved.accessKeyId.trim()) &&
    saved.driver === draft.driver;

  const handleSave = () => {
    saveMutation.mutate();
  };

  const handleReset = () => {
    setDraft(saved);
    setSecretKey("");
    setClearSecret(false);
    setTestFeedback(null);
  };

  return (
    <SettingsPageFrame
      title="스토리지"
      description="첨부 파일과 이미지를 보관할 저장소를 선택하고 연결해요."
      footer={
        <DirtyActionBar
          dirty={isDirty}
          onReset={handleReset}
          onSave={handleSave}
        />
      }
    >
      {/* 1. 저장소 방식 (4행 오픈 토널 라디오) */}
      <section aria-label="저장소 방식" className="flex flex-col gap-2.5">
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          저장소 방식
        </h2>
        <div role="radiogroup" aria-label="파일 저장소 선택" className="flex flex-col gap-1.5">
          {STORAGE_DRIVERS.map((option) => {
            const selected = draft.driver === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setDraft((prev) => ({
                    ...prev,
                    driver: option.id,
                    pathStyle:
                      option.id === "r2" || option.id === "custom" ? true : prev.pathStyle,
                  }));
                  setTestFeedback(null);
                }}
                className={
                  selected
                    ? "w-full text-left px-4 py-3 rounded-field bg-brand-quiet flex items-center justify-between gap-3 transition-colors"
                    : "w-full text-left px-4 py-3 rounded-field hover:bg-surface-hover active:bg-surface-active flex items-center justify-between gap-3 transition-colors"
                }
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    name={option.icon}
                    variant={selected ? "duotone" : "linear"}
                    size={19}
                    className={selected ? "text-normal shrink-0" : "text-quiet shrink-0"}
                  />
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[13px] font-medium text-normal truncate">
                        {option.title}
                      </span>
                      {option.badge ? (
                        <span className="inline-flex items-center h-5 px-1.5 rounded-selector bg-surface-lowered text-[10.5px] font-medium text-quiet shrink-0">
                          {option.badge}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[12px] leading-4 text-quiet break-keep">
                      {option.desc}
                    </span>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={
                    selected
                      ? "w-[18px] h-[18px] rounded-full border-2 border-brand flex items-center justify-center shrink-0"
                      : "w-[18px] h-[18px] rounded-full border-2 border-quiet/35 flex items-center justify-center shrink-0"
                  }
                >
                  {selected ? <span className="w-2 h-2 rounded-full bg-brand" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2A. 외부 오브젝트 스토리지 연결 설정 */}
      {!isLocal ? (
        <>
          <section
            aria-label="연결 설정"
            className="border-t border-surface pt-6 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5 min-w-0">
                <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                  연결 설정
                </h2>
                <p className="text-[12.5px] leading-4 text-quiet">{activeDriver.configSub}</p>
              </div>
              <span
                className={
                  isConfigured
                    ? "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-success-quiet text-[11.5px] font-medium text-success-on-quiet shrink-0"
                    : "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-surface-lowered text-[11.5px] font-medium text-quiet shrink-0"
                }
              >
                <span
                  className={
                    isConfigured
                      ? "w-1.5 h-1.5 rounded-full bg-success"
                      : "w-1.5 h-1.5 rounded-full bg-current opacity-55"
                  }
                />
                {isConfigured ? "연결됨" : "설정 필요"}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-4">
              <label className="flex flex-col gap-1.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">버킷 이름</span>
                <TextField
                  type="text"
                  placeholder="cowork-media-prod"
                  value={draft.bucket}
                  onChange={(e) => setDraft((prev) => ({ ...prev, bucket: e.target.value }))}
                  className="font-mono"
                />
              </label>

              <label className="flex flex-col gap-1.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">리전 · 계정 ID</span>
                <TextField
                  type="text"
                  placeholder="auto"
                  value={draft.region}
                  onChange={(e) => setDraft((prev) => ({ ...prev, region: e.target.value }))}
                  className="font-mono"
                />
              </label>

              <label className="md:col-span-2 flex flex-col gap-1.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">엔드포인트 URL</span>
                <TextField
                  type="url"
                  placeholder="https://account-id.r2.cloudflarestorage.com"
                  value={draft.endpoint}
                  onChange={(e) => setDraft((prev) => ({ ...prev, endpoint: e.target.value }))}
                  className="font-mono"
                />
              </label>

              <label className="flex flex-col gap-1.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">Access Key ID</span>
                <TextField
                  type="text"
                  placeholder="r2_prod_key"
                  value={draft.accessKeyId}
                  onChange={(e) => setDraft((prev) => ({ ...prev, accessKeyId: e.target.value }))}
                  className="font-mono"
                />
              </label>

              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="st-sk" className="text-[13px] font-medium text-normal">
                    Secret Access Key
                  </label>
                  {draft.hasSecretKey && !clearSecret ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-medium text-success-on-quiet">저장됨</span>
                      <span className="text-quiet/40 text-[11px]" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setClearSecret(true);
                          setSecretKey("");
                        }}
                        className="text-[11px] font-medium text-danger hover:underline rounded-sm"
                      >
                        제거
                      </button>
                    </div>
                  ) : null}
                </div>
                <TextField
                  id="st-sk"
                  type="password"
                  autoComplete="new-password"
                  placeholder={draft.hasSecretKey ? "변경 시에만 입력" : "Secret Key 입력"}
                  disabled={clearSecret}
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                />
                <span className="text-[12px] leading-4 text-quiet">
                  AES-256-GCM으로 암호화해 보관해요.
                </span>
              </div>

              <div className="md:col-span-2 flex flex-col gap-1.5 min-w-0">
                <label htmlFor="st-cdn" className="text-[13px] font-medium text-normal">
                  퍼블릭 · CDN 주소{" "}
                  <span className="text-[12px] text-quiet font-normal">(선택)</span>
                </label>
                <TextField
                  id="st-cdn"
                  type="url"
                  placeholder="https://media.haekii.example"
                  value={draft.publicCdnUrl}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, publicCdnUrl: e.target.value }))
                  }
                  className="font-mono"
                />
                <span className="text-[12px] leading-4 text-quiet">
                  설정한 주소로 첨부 이미지와 WebP 썸네일을 제공해요.
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-surface flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">Path-style 주소 사용</span>
                <span className="text-[12.5px] leading-4 text-quiet">
                  버킷 이름을 경로에 포함해요. Cloudflare R2 · 사내 MinIO 연결 시 켜세요.
                </span>
              </div>
              <CoworkToggle
                checked={draft.pathStyle}
                ariaLabel="Path-style 주소 사용"
                onChange={(next) => setDraft((prev) => ({ ...prev, pathStyle: next }))}
              />
            </div>
          </section>

          <section
            aria-label="연결 테스트"
            className="border-t border-surface pt-6 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5 min-w-0">
                <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                  연결 테스트
                </h2>
                <p className="text-[12.5px] leading-4 text-quiet">
                  저장된 키로 버킷 읽기·쓰기 권한을 확인해요.
                </p>
              </div>
              <button
                type="button"
                disabled={testMutation.isPending}
                onClick={() => testMutation.mutate()}
                className="cowork-btn-secondary h-10 px-4 shrink-0 disabled:opacity-55"
              >
                {testMutation.isPending ? "확인 중..." : "연결 테스트"}
              </button>
            </div>
            {testFeedback ? (
              <p
                className={
                  testFeedback.ok
                    ? "text-[12px] font-medium text-success-on-quiet inline-flex items-center gap-1.5"
                    : "text-[12px] font-medium text-danger inline-flex items-center gap-1.5"
                }
              >
                <Icon name={testFeedback.ok ? "check-circle" : "danger"} size={15} />
                <span>{testFeedback.message}</span>
              </p>
            ) : null}
          </section>
        </>
      ) : (
        /* 2B. 로컬 스토리지 정보 */
        <section
          aria-label="로컬 스토리지 정보"
          className="border-t border-surface pt-6 flex flex-col gap-3"
        >
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            로컬 스토리지 정보
          </h2>
          <div className="flex flex-col divide-y divide-surface">
            <div className="py-3 flex items-center justify-between gap-6">
              <span className="text-[13px] font-medium text-normal">저장 경로</span>
              <span className="font-mono text-[13px] text-quiet">/app/data/blobs</span>
            </div>
            <div className="py-3 flex items-center justify-between gap-6">
              <span className="text-[13px] font-medium text-normal">중복 제거</span>
              <span className="text-[13px] text-quiet">SHA-256 CAS 활성</span>
            </div>
            <div className="py-3 flex items-center justify-between gap-6">
              <span className="text-[13px] font-medium text-normal">이미지 최적화</span>
              <span className="text-[13px] text-quiet">
                업로드 시 WebP 400px · 1280px 자동 생성
              </span>
            </div>
          </div>
        </section>
      )}
    </SettingsPageFrame>
  );
}
