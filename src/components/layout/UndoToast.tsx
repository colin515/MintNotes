import { Undo2 } from "lucide-react";
export function UndoToast({
  toast,
  undo,
}: {
  toast?: { message: string; undo: boolean };
  undo: () => void;
}) {
  return (
    toast && (
      <div className="toast row" role="status">
        {toast.message}
        {toast.undo && (
          <button onClick={undo}>
            <Undo2 />
            Undo <kbd>Ctrl+Z</kbd>
          </button>
        )}
      </div>
    )
  );
}
