import { Button, Card, useToast } from "@haekii-studio/ui-react";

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
        title: "클립보드에 복사했습니다.",
        description: title,
        color: "success",
      });
    } catch {
      toast.show({
        title: "복사에 실패했습니다.",
        description: "직접 선택해 복사해 주세요.",
        color: "warning",
      });
    }
  };

  return (
    <Card
      variant="outlined"
      size="m"
      header={
        <div className="cowork-row-between">
          <div>
            <strong>{title}</strong>
            {description ? <div className="cowork-muted">{description}</div> : null}
          </div>
          <Button variant="outlined" size="s" onClick={() => void handleCopy()}>
            복사
          </Button>
        </div>
      }
    >
      <pre className="cowork-code">{code}</pre>
    </Card>
  );
}
