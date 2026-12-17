import { Modal } from "./Modal";
export function ConfirmDialog({
  title,
  text,
  close,
  confirm,
}: {
  title: string;
  text: string;
  close: () => void;
  confirm: () => void;
}) {
  return (
    <Modal title={title} close={close}>
      <p>{text}</p>
      <footer>
        <button onClick={close}>Cancel</button>
        <button className="danger" onClick={confirm}>
          {title}
        </button>
      </footer>
    </Modal>
  );
}
