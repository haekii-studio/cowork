import { Button, useToast } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";

interface CodeSnippetProps {
  title: string;
  description?: string;
  code: string;
}

export function CodeSnippet({ title, description, code }: CodeSnippetProps) {
  const toast = useToast();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.show({
        title: "클립보드에 복사했어요.",
        description: title,
        color: "success",
      });
    } catch {
      toast.show({
        title: "복사에 실패했어요.",
        description: "직접 선택해 복사해 주세요.",
        color: "warning",
      });
    }
  };

  return (
    <div className="rounded-field border border-surface bg-surface-lowered/40 overflow-hidden min-w-0">
      <div className="px-3.5 py-2 border-b border-surface bg-surface-lowered/60 flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
          <span className="font-mono text-[12px] font-medium text-normal truncate">{title}</span>
          {description ? (
            <span className="text-[12px] text-quiet truncate">{description}</span>
          ) : null}
        </div>
        <Button
          variant="plain"
          size="xs"
          start={<Icon name="copy" size={13} />}
          className="shrink-0 text-quiet hover:text-normal"
          onClick={() => void handleCopy()}
        >
          복사
        </Button>
      </div>
      <pre className="fellow-code !m-0 !border-0 !rounded-none !bg-transparent overflow-x-auto">
        {code}
      </pre>
    </div>
  );
}
