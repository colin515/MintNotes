import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement;
    if (!box.current?.contains(prev)) box.current?.focus();
    return () => prev?.focus();
  }, []);
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        tabIndex={-1}
        role="dialog"
        aria-label={title}
        aria-modal="true"
        className={"modal " + (wide ? "wide" : "")}
        ref={box}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          const items = box.current!.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input,textarea,[tabindex="0"]',
          );
          if (e.shiftKey && document.activeElement === items[0]) {
            e.preventDefault();
            items[items.length - 1]?.focus();
          } else if (
            !e.shiftKey &&
            document.activeElement === items[items.length - 1]
          ) {
            e.preventDefault();
            items[0]?.focus();
          }
        }}
      >
        <div className="row">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon end"
            aria-label="Close"
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
