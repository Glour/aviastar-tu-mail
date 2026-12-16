import * as Select from "@radix-ui/react-select";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Check, ChevronDown, ChevronUp, MailOpen } from "lucide-react";
import { useState, useEffect, type ReactElement } from "react";

type Option = { value: string; label: string; tone?: string };
export function Menu({
  label,
  value,
  options,
  change,
  disabled = false,
}: {
  label: string;
  value: string;
  options: Option[];
  change: (v: string) => void;
  disabled?: boolean;
}) {
  const current = options.find((item) => item.value === value);
  return (
    <Select.Root
      value={value || "none"}
      onValueChange={(v) => change(v === "none" ? "" : v)}
      disabled={disabled}
    >
      <Select.Trigger aria-label={label} className="menu-trigger">
        <Select.Value>
          <span className="menu-value">
            {current?.tone && <span className={"dot " + current.tone} />}
            {current?.label}
          </span>
        </Select.Value>
        <Select.Icon asChild>
          <ChevronDown />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="menu-content"
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          align="start"
        >
          <Select.ScrollUpButton className="menu-scroll">
            <ChevronUp size={15} />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {options.map(({ value: v, label: text, tone }) => (
              <Select.Item
                key={v}
                value={v || "none"}
                className="menu-item"
                textValue={text}
              >
                {tone && <span className={"dot " + tone} />}
                <Select.ItemText>{text}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={16} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="menu-scroll">
            <ChevronDown size={15} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

export function MailPreview({
  sender,
  subject,
  body,
  children,
}: {
  sender: string;
  subject: string;
  body: string;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!(
        event.target instanceof Element && event.target.closest(".mail-preview")
      ))
        setOpen(false);
    }
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  }, [open]);
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="mail-preview"
          side="right"
          align="start"
          sideOffset={12}
          collisionPadding={16}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mail-from">
            <MailOpen size={16} />
            {sender}
          </div>
          {subject && <strong>{subject}</strong>}
          <div className="preview-text">{body}</div>
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

const symbols = [
  <>
    <path d="M5 18 23 5q1-1 2 0l18 13v20H5Z" fill="#fa8a52" />
    <rect
      x="10"
      y="9"
      width="28"
      height="25"
      rx="3"
      fill="#fff"
      stroke="#f8c7ac"
      strokeWidth="1.4"
    />
    <path
      d="M16 16h16m-16 5h10"
      stroke="#f69b67"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <path
      d="M5 18 24 31 43 18v19a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4Z"
      fill="#ff985b"
    />
    <path d="M6 39 22 28q2-1 4 0l16 11q-1 2-4 2H10q-3 0-4-2" fill="#ee581a" />
  </>,
  <>
    <path fill="#66c9bb" d="M5 14 24 4l19 10-19 11Z" />
    <path fill="#24a797" d="m5 14 19 10v20L7 35q-2-1-2-3Z" />
    <path fill="#087e78" d="M43 14 24 24v20l17-9q2-1 2-3Z" />
    <path d="m13 10 5-3 19 10v8l-5 3v-8z" fill="#d2fff5" />
    <path
      d="m10 30 7 4"
      stroke="#baf4e9"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  </>,
  <>
    <rect x="5" y="6" width="31" height="36" rx="6" fill="#597acc" />
    <rect x="10" y="10" width="21" height="27" rx="3" fill="#fff" />
    <path
      d="M15 16h11m-11 5h8m-8 5h5"
      stroke="#91ade8"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <path
      d="m22 33 15-15q2-2 4 0l3 3q2 2 0 4L29 40l-9 2z"
      fill="#244993"
      stroke="#ebf1ff"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path d="m36 21 5 5" stroke="#adcbff" strokeWidth="2" />
  </>,
  <>
    <path d="M4 13q0-5 5-5h11l6 6h13q5 0 5 5v15H4z" fill="#627792" />
    <rect x="8" y="17" width="32" height="15" rx="2" fill="#fff" />
    <path d="M4 23q0-2 3-2h34q3 0 3 2v12q0 5-5 5H9q-5 0-5-5z" fill="#8da2bf" />
    <path d="M18 29h12" stroke="white" strokeWidth="3" strokeLinecap="round" />
  </>,
];
export function MetricIcon({ index }: { index: number }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      {symbols[index]}
    </svg>
  );
}
