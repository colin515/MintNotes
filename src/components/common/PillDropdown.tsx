import {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Check } from "lucide-react";
import { priorities, titleCase } from "../../lib/types";
type Props<T extends string> = {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  label?: (v: T) => string;
  children?: ReactNode;
  kind?: string;
  title?: string;
  disabled?: boolean;
};
export function PillDropdown<T extends string>({
  value,
  options,
  onChange,
  label = titleCase,
  children,
  kind = "pill",
  title,
  disabled,
}: Props<T>) {
  const [open, set] = useState(false),
    trigger = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const close = () => {
    set(false);
    trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const m = menu.current!,
      r = trigger.current!.getBoundingClientRect();
    m.style.left =
      Math.max(5, Math.min(innerWidth - m.offsetWidth - 6, r.left)) + "px";
    m.style.top =
      Math.max(
        5,
        r.bottom + m.offsetHeight + 6 > innerHeight
          ? r.top - m.offsetHeight - 4
          : r.bottom + 4,
      ) + "px";
    m.querySelector<HTMLButtonElement>("[aria-checked=true]")?.focus({
      preventScroll: true,
    });
    if (!m.contains(document.activeElement)) m.querySelector("button")?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: Event) => {
      if (
        !menu.current?.contains(e.target as Node) &&
        !trigger.current?.contains(e.target as Node)
      )
        set(false);
    };
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);
  const priority = priorities.some((p) => p === value);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-label={title}
        title={title}
        aria-expanded={open}
        aria-haspopup="menu"
        className={kind + " " + (kind.includes("pill") ? value : "")}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            set(true);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          set(!open);
        }}
      >
        {children ?? (
          <>
            {priority && <i />}
            {label(value)}
            <ChevronDown size={12} />
          </>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="popup"
            role="menu"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              const buttons = Array.from(
                menu.current!.querySelectorAll("button"),
              );
              const n = buttons.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (e.key === "Escape" || e.key === "Tab") {
                close();
                return;
              }
              if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                buttons[
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? buttons.length - 1
                      : (n + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) %
                        buttons.length
                ].focus();
              }
            }}
          >
            {options.map((v) => (
              <button
                key={v}
                type="button"
                role="menuitemradio"
                aria-checked={v === value}
                onClick={() => {
                  close();
                  if (v !== value || children) onChange(v);
                }}
              >
                {label(v)}
                {v === value && <Check />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
