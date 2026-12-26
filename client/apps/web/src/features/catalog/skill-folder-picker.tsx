import { useRef, useState, type ChangeEvent } from "react";
import { Badge, Button, Callout } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import type { IncomingSkillFileInput } from "@/shared/api/types";

export interface SelectedSkillUploadFile extends IncomingSkillFileInput {
  sizeBytes: number;
}

export interface DetectedSkillFrontmatter {
  slug?: string;
  title?: string;
  description?: string;
}

interface SkillFolderPickerProps {
  files: readonly SelectedSkillUploadFile[];
  onChange: (next: SelectedSkillUploadFile[]) => void;
  onSkillMdDetected?: (content: string, meta: DetectedSkillFrontmatter) => void;
  hint?: string;
}

const TEXT_EXTENSIONS = new Set([
  "md",
  "mdx",
  "txt",
  "json",
  "yaml",
  "yml",
  "toml",
  "ini",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "sql",
  "css",
  "scss",
  "html",
  "xml",
  "svg",
  "csv",
  "tsv",
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 200;

function isIgnoredRelPath(relPath: string): boolean {
  const parts = relPath.split("/");
  return parts.some(
    (p) => p === ".git" || p === "node_modules" || p === ".DS_Store" || p === "Thumbs.db",
  );
}

function isTextFile(file: File, relPath: string): boolean {
  const lowerMime = (file.type || "").toLowerCase();
  if (
    lowerMime.startsWith("text/") ||
    lowerMime.includes("json") ||
    lowerMime.includes("yaml") ||
    lowerMime.includes("xml") ||
    lowerMime.includes("svg")
  ) {
    return true;
  }
  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx >= 0 ? relPath.slice(dotIdx + 1).toLowerCase() : "";
  return ext.length > 0 && TEXT_EXTENSIONS.has(ext);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function parseSimpleFrontmatter(raw: string): DetectedSkillFrontmatter {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---/.exec(normalized);
  if (!match?.[1]) return {};
  const meta: DetectedSkillFrontmatter = {};
  for (const line of match[1].split("\n")) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1]?.toLowerCase();
    const val = kv[2]?.trim().replace(/^["']|["']$/g, "");
    if (!val) continue;
    if (key === "name" && /^[a-z0-9-]+$/.test(val)) meta.slug = val;
    if (key === "title") meta.title = val;
    if (key === "description") meta.description = val;
  }
  return meta;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SkillFolderPicker({
  files,
  onChange,
  onSkillMdDetected,
  hint,
}: SkillFolderPickerProps) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const processFileList = async (list: FileList | null, stripCommonRoot: boolean) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError(null);

    try {
      const rawFiles = Array.from(list);
      const rawPaths = rawFiles.map((f) =>
        (f.webkitRelativePath || f.name).replace(/\\/g, "/").replace(/^\/+/, ""),
      );

      // 폴더 통째로 업로드 시 최상위 공통 폴더명(예: my-skill/)을 제거해 스킬 루트 상대 경로로 맞춘다.
      let rootPrefix = "";
      if (stripCommonRoot && rawPaths.length > 0) {
        const firstSegments = new Set(
          rawPaths.map((p) => (p.includes("/") ? p.split("/")[0] : "")),
        );
        const [only] = [...firstSegments];
        if (firstSegments.size === 1 && only) {
          rootPrefix = `${only}/`;
        }
      }

      const merged = new Map<string, SelectedSkillUploadFile>(
        files.map((item) => [item.relPath, item]),
      );

      for (let i = 0; i < rawFiles.length; i++) {
        const file = rawFiles[i]!;
        let relPath = rawPaths[i]!;
        if (rootPrefix && relPath.startsWith(rootPrefix)) {
          relPath = relPath.slice(rootPrefix.length);
        }
        if (!relPath || isIgnoredRelPath(relPath)) continue;

        if (file.size > MAX_FILE_BYTES) {
          setError(`'${relPath}' 파일이 10MB 제한을 초과하여 제외되었습니다.`);
          continue;
        }

        if (relPath.toLowerCase() === "skill.md") {
          const text = (await file.text()).replace(/\r\n/g, "\n");
          const meta = parseSimpleFrontmatter(text);
          if (!meta.slug && rootPrefix) {
            const folderSlug = rootPrefix.slice(0, -1).toLowerCase().replace(/[^a-z0-9-]/g, "-");
            if (folderSlug.length >= 2) meta.slug = folderSlug;
          }
          onSkillMdDetected?.(text, meta);
          continue;
        }

        const textMode = isTextFile(file, relPath);
        const executable =
          relPath.endsWith(".sh") || relPath.endsWith(".bash") || relPath.endsWith(".zsh");

        if (textMode) {
          const text = (await file.text()).replace(/\r\n/g, "\n");
          merged.set(relPath, {
            relPath,
            content: text,
            mimeType: file.type || undefined,
            isBinary: false,
            executable,
            sizeBytes: file.size,
          });
        } else {
          const buf = await file.arrayBuffer();
          merged.set(relPath, {
            relPath,
            contentBase64: arrayBufferToBase64(buf),
            mimeType: file.type || "application/octet-stream",
            isBinary: true,
            executable,
            sizeBytes: file.size,
          });
        }
      }

      const nextList = [...merged.values()].sort((a, b) => a.relPath.localeCompare(b.relPath));
      if (nextList.length > MAX_FILES) {
        setError(`첨부 파일은 최대 ${MAX_FILES}개까지 올릴 수 있습니다.`);
        onChange(nextList.slice(0, MAX_FILES));
      } else {
        onChange(nextList);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "파일을 읽는 중 오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleFolderChange = (e: ChangeEvent<HTMLInputElement>) => {
    void processFileList(e.target.files, true);
    e.target.value = "";
  };

  const handleFilesChange = (e: ChangeEvent<HTMLInputElement>) => {
    void processFileList(e.target.files, false);
    e.target.value = "";
  };

  const removeFile = (relPath: string) => {
    onChange(files.filter((f) => f.relPath !== relPath));
  };

  const folderAttrs = { webkitdirectory: "", directory: "" } as Record<string, string>;

  return (
    <div className="cowork-stack-xs">
      <div className="cowork-row" style={{ flexWrap: "wrap", gap: "var(--hkui-sys-space-xs)" }}>
        <input
          ref={folderInputRef}
          type="file"
          multiple
          hidden
          onChange={handleFolderChange}
          {...folderAttrs}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={handleFilesChange}
        />
        <Button
          type="button"
          size="s"
          variant="outlined"
          loading={busy}
          start={<Icon name="folder" size={14} />}
          onClick={() => folderInputRef.current?.click()}
        >
          스킬 폴더 통째로 선택
        </Button>
        <Button
          type="button"
          size="s"
          variant="outlined"
          loading={busy}
          start={<Icon name="paperclip" size={14} />}
          onClick={() => fileInputRef.current?.click()}
        >
          파일 추가 (문서·이미지·스크립트)
        </Button>
        {files.length > 0 ? (
          <Button
            type="button"
            size="s"
            variant="plain"
            color="danger"
            onClick={() => onChange([])}
          >
            목록 비우기 ({files.length})
          </Button>
        ) : null}
      </div>

      {hint ? (
        <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
          {hint}
        </span>
      ) : null}

      {error ? (
        <Callout color="danger" size="xs" role="alert">
          <p>{error}</p>
        </Callout>
      ) : null}

      {files.length > 0 ? (
        <div
          className="cowork-stack-2xs"
          style={{
            maxHeight: "180px",
            overflowY: "auto",
            padding: "var(--hkui-sys-space-xs)",
            border: "1px solid var(--hkui-sys-color-surface-border)",
            borderRadius: "var(--hkui-sys-radius-m)",
          }}
        >
          {files.map((f) => (
            <div key={f.relPath} className="cowork-row-between" style={{ gap: "8px" }}>
              <div className="cowork-row" style={{ gap: "6px", minWidth: 0 }}>
                <Icon name={f.isBinary ? "image" : "document"} size={13} />
                <span
                  className="cowork-mono"
                  style={{
                    fontSize: "var(--hkui-sys-font-size-xs)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {f.relPath}
                </span>
                <span className="cowork-muted" style={{ fontSize: "11px", flexShrink: 0 }}>
                  {formatBytes(f.sizeBytes)}
                </span>
                {f.isBinary ? (
                  <Badge color="neutral" variant="filled" size="xs">
                    바이너리
                  </Badge>
                ) : null}
                {f.executable ? (
                  <Badge color="warning" variant="outlined" size="xs">
                    +x
                  </Badge>
                ) : null}
              </div>
              <Button
                type="button"
                size="xs"
                variant="plain"
                aria-label={`${f.relPath} 제거`}
                onClick={() => removeFile(f.relPath)}
              >
                <Icon name="close" size={12} />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
