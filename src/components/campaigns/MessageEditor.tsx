import { useRef, useCallback } from "react";
import { Bold, Italic, Strikethrough, Code, Variable } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const VARIABLES = [
  { label: "{nome}", value: "{nome}" },
  { label: "{empresa}", value: "{empresa}" },
  { label: "{cidade}", value: "{cidade}" },
  { label: "{phone}", value: "{phone}" },
];

const FORMATS = [
  { icon: Bold, wrap: ["*", "*"], label: "Negrito" },
  { icon: Italic, wrap: ["_", "_"], label: "Itálico" },
  { icon: Strikethrough, wrap: ["~", "~"], label: "Tachado" },
  { icon: Code, wrap: ["```", "```"], label: "Monospace" },
];

interface MessageEditorProps {
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
}

export default function MessageEditor({ value, onChange, maxLength = 4096 }: MessageEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const insertAtCursor = useCallback(
    (text: string) => {
      const el = textareaRef.current;
      if (!el) { onChange(value + text); return; }
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const newVal = value.slice(0, start) + text + value.slice(end);
      onChange(newVal);
      requestAnimationFrame(() => {
        el.focus();
        el.selectionStart = el.selectionEnd = start + text.length;
      });
    },
    [value, onChange]
  );

  const wrapSelection = useCallback(
    (before: string, after: string) => {
      const el = textareaRef.current;
      if (!el) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const selected = value.slice(start, end);
      const wrapped = before + (selected || "texto") + after;
      const newVal = value.slice(0, start) + wrapped + value.slice(end);
      onChange(newVal);
      requestAnimationFrame(() => {
        el.focus();
        if (selected) {
          el.selectionStart = start;
          el.selectionEnd = start + wrapped.length;
        } else {
          el.selectionStart = start + before.length;
          el.selectionEnd = start + before.length + 5;
        }
      });
    },
    [value, onChange]
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 flex-wrap">
        {FORMATS.map((f) => (
          <Button
            key={f.label}
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={f.label}
            onClick={() => wrapSelection(f.wrap[0], f.wrap[1])}
          >
            <f.icon className="h-4 w-4" />
          </Button>
        ))}

        <div className="w-px h-6 bg-border mx-1" />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs gap-1">
              <Variable className="h-3.5 w-3.5" />
              Variáveis
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {VARIABLES.map((v) => (
              <DropdownMenuItem key={v.value} onClick={() => insertAtCursor(v.value)}>
                <code className="text-xs mr-2 text-primary">{v.value}</code>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
        placeholder="Digite sua mensagem aqui..."
        className="min-h-[160px] resize-y"
      />

      <p className="text-xs text-muted-foreground text-right">
        {value.length}/{maxLength}
      </p>
    </div>
  );
}
