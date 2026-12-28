import { useMemo, useState, type ChangeEvent } from "react";
import {
  Button,
  Callout,
  Field,
  SegmentedControl,
  Select,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CalendarIcsImportResultView, CalendarView } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

interface CalendarIcsDialogProps {
  open: boolean;
  calendars: readonly CalendarView[];
  defaultFromDateKey: string;
  defaultToDateKey: string;
  importing: boolean;
  importResult: CalendarIcsImportResultView | null;
  onClose: () => void;
  onImport: (payload: { calendarId: string; icsText: string }) => void;
}

/**
 * `.ics` 일정 파일 가져오기 · 내보내기 모달 (고정 헤더 + 스크롤 본문 + 하단 고정 푸터).
 * 파일 선택은 ESLint 허용 예외인 `<input type="file" accept=".ics,text/calendar" />`만 사용합니다.
 */
export function CalendarIcsDialog({
  open,
  calendars,
  defaultFromDateKey,
  defaultToDateKey,
  importing,
  importResult,
  onClose,
  onImport,
}: CalendarIcsDialogProps) {
  const toast = useToast();
  const [mode, setMode] = useState<"export" | "import">("export");
  const [exportCalendarId, setExportCalendarId] = useState<string>("");
  const [exporting, setExporting] = useState(false);
  const [importCalendarId, setImportCalendarId] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");
  const [icsText, setIcsText] = useState<string>("");
  const [readError, setReadError] = useState<string | null>(null);

  const exportableCalendars = useMemo(
    () => calendars.filter((cal) => cal.scopeType !== "holiday"),
    [calendars],
  );
  const writableCalendars = useMemo(
    () =>
      calendars.filter(
        (cal) =>
          cal.canWrite &&
          !cal.isReadOnly &&
          cal.scopeType !== "external" &&
          cal.scopeType !== "holiday",
      ),
    [calendars],
  );

  const effectiveImportCalendarId =
    importCalendarId && writableCalendars.some((c) => c.id === importCalendarId)
      ? importCalendarId
      : (writableCalendars[0]?.id ?? "");

  const handleClose = () => {
    setFileName("");
    setIcsText("");
    setReadError(null);
    onClose();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setReadError("1MB 이하의 .ics 파일만 가져올 수 있어요.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      if (!content.includes("BEGIN:VCALENDAR")) {
        setReadError("유효한 iCalendar(.ics) 파일이 아닌 것 같아요.");
        setIcsText("");
        setFileName("");
        return;
      }
      setReadError(null);
      setFileName(file.name);
      setIcsText(content);
    };
    reader.onerror = () => {
      setReadError("파일을 읽지 못했어요. 다시 시도해 주세요.");
    };
    reader.readAsText(file, "utf-8");
  };

  const handleDownloadExport = async () => {
    setExporting(true);
    try {
      const icsData = await coworkApi.calendar.exportIcsText({
        calendarId: exportCalendarId || undefined,
        from: `${defaultFromDateKey}T00:00:00.000Z`,
        to: `${defaultToDateKey}T23:59:59.999Z`,
      });
      const blob = new Blob([icsData], { type: "text/calendar;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = "cowork-calendar.ics";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : ".ics 파일을 내보내지 못했어요.",
        color: "danger",
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <ResponsiveFormDialog
      id="calendar-ics-dialog"
      open={open}
      label="iCalendar(.ics) 가져오기 및 내보내기"
      size="s"
      className="cowork-flush-dialog"
      onClose={handleClose}
    >
      <div className="flex flex-col flex-1 min-h-0 w-full max-h-[85dvh] max-md:max-h-none max-md:h-full">
        {/* 상단 고정 헤더 */}
        <header className="shrink-0 px-5 pt-4 pb-3 border-b border-surface flex flex-col gap-3 bg-surface">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
                .ics 가져오기 · 내보내기
              </h2>
              <p className="text-[12.5px] text-quiet m-0 mt-0.5">
                표준 iCalendar 파일로 일정을 옮길 수 있어요.
              </p>
            </div>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={handleClose}
              className="!w-8 !h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          <SegmentedControl
            label="작업 방식"
            size="m"
            fit="equal"
            value={mode}
            onValueChange={(value) => setMode(value as "export" | "import")}
            options={[
              { value: "export", label: "내보내기" },
              { value: "import", label: "가져오기" },
            ]}
          />
        </header>

        {/* 중간 스크롤 본문 */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 flex flex-col gap-4">
          {mode === "export" ? (
            <>
              <Field label="대상 캘린더">
                <Select
                  variant="filled"
                  size="m"
                  value={exportCalendarId}
                  onChange={(e) => setExportCalendarId(e.target.value)}
                >
                  <option value="">전체 캘린더</option>
                  {exportableCalendars.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="m-0 text-[12px] text-quiet">
                기간: {defaultFromDateKey} ~ {defaultToDateKey}
              </p>
            </>
          ) : (
            <>
              <Field label="저장할 캘린더" required>
                <Select
                  variant="filled"
                  size="m"
                  value={effectiveImportCalendarId}
                  onChange={(e) => setImportCalendarId(e.target.value)}
                  disabled={writableCalendars.length === 0}
                >
                  {writableCalendars.length === 0 ? (
                    <option value="">쓰기 가능한 캘린더 없음</option>
                  ) : (
                    writableCalendars.map((cal) => (
                      <option key={cal.id} value={cal.id}>
                        {cal.name}
                      </option>
                    ))
                  )}
                </Select>
              </Field>

              <div className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">.ics 파일 선택</span>
                <label className="flex items-center justify-between gap-3 rounded-field bg-surface-lowered px-3 py-2.5 text-[12.5px] text-normal cursor-pointer hover:bg-surface-hover transition-colors">
                  <span className="inline-flex items-center gap-2 min-w-0 truncate">
                    <Icon name="upload" size={15} className="text-quiet shrink-0" />
                    <span className="truncate">{fileName || "파일을 선택해 주세요 (.ics)"}</span>
                  </span>
                  <input
                    type="file"
                    accept=".ics,text/calendar"
                    className="sr-only"
                    onChange={handleFileChange}
                  />
                </label>
              </div>

              {readError ? (
                <Callout color="danger" size="s" role="alert">
                  <p className="m-0 text-[12.5px]">{readError}</p>
                </Callout>
              ) : null}

              {importResult ? (
                <Callout color={importResult.errors.length > 0 ? "warning" : "success"} size="s">
                  <p className="m-0 text-[12.5px]">
                    가져옴 {importResult.importedCount}건 · 건너뜀 {importResult.skippedCount}건
                  </p>
                  {importResult.errors.length > 0 ? (
                    <ul className="m-0 mt-1 pl-4 text-[12px]">
                      {importResult.errors.slice(0, 5).map((err, idx) => (
                        <li key={`${idx}-${err}`}>{err}</li>
                      ))}
                    </ul>
                  ) : null}
                </Callout>
              ) : null}
            </>
          )}
        </div>

        {/* 하단 고정 푸터 */}
        <footer className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:py-3.5 border-t border-surface bg-surface flex items-center justify-end gap-2">
          <Button variant="outlined" size="s" onClick={handleClose}>
            닫기
          </Button>
          {mode === "export" ? (
            <Button
              color="brand"
              size="s"
              loading={exporting}
              start={<Icon name="download" size={14} />}
              onClick={() => void handleDownloadExport()}
            >
              .ics 다운로드
            </Button>
          ) : (
            <Button
              color="brand"
              size="s"
              loading={importing}
              disabled={!effectiveImportCalendarId || !icsText}
              onClick={() =>
                onImport({
                  calendarId: effectiveImportCalendarId,
                  icsText,
                })
              }
            >
              가져오기 실행
            </Button>
          )}
        </footer>
      </div>
    </ResponsiveFormDialog>
  );
}
