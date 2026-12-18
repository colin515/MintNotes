import { useEffect, useState, type ClipboardEvent } from "react";
import { Image, Trash2 } from "lucide-react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import type { LocalImage } from "../../lib/types";
import { Modal } from "./Modal";

export function clipboardImage(
  event: ClipboardEvent,
  add: (mime: string, data: string) => void,
  error: (reason: string) => void,
) {
  const file = Array.from(event.clipboardData.files).find((f) =>
    /^image\/(png|jpeg|webp|gif)$/.test(f.type),
  );
  if (!file) return;
  event.preventDefault();
  event.stopPropagation();
  if (file.size > 10_000_000) {
    error("Image exceeds 10 MB");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => add(file.type, String(reader.result).split(",")[1]);
  reader.onerror = () => error("Could not read the pasted image");
  reader.readAsDataURL(file);
}

export function useImagePaste(id: string, comment?: string) {
  const { change, notify } = useApp();
  return (event: ClipboardEvent) =>
    clipboardImage(
      event,
      (mime, data_base64) => {
        void change(
          { kind: "image_add", id, comment, mime, data_base64 },
          "Image attached",
        );
      },
      notify,
    );
}

function Preview({
  image,
  editable,
}: {
  image: LocalImage;
  editable: boolean;
}) {
  const { change, notify } = useApp();
  const [src, load] = useState("");
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .image(image.id)
      .then((data) => {
        if (live) load(data);
      })
      .catch(() => {
        if (live) notify("Could not load image");
      });
    return () => {
      live = false;
    };
  }, [image.id]);
  return (
    <figure className="local-image">
      {src && (
        <button title="Zoom attached screenshot" onClick={() => setZoom(true)}>
          <img alt="Pasted screenshot" src={src} />
        </button>
      )}
      {!src && <Image />}
      {editable && (
        <button
          className="icon quiet"
          title="Remove attachment"
          onClick={() =>
            change({ kind: "image_remove", id: image.id }, "Attachment removed")
          }
        >
          <Trash2 />
        </button>
      )}
      {zoom && (
        <Modal title="Pasted screenshot" wide close={() => setZoom(false)}>
          <img className="zoom-image" alt="Pasted screenshot" src={src} />
        </Modal>
      )}
    </figure>
  );
}

export function LocalImages({
  id,
  comment,
  note,
  editable = true,
}: {
  id: string;
  comment?: string;
  note?: string;
  editable?: boolean;
}) {
  const { data } = useApp();
  const images = data.local_images.filter(
    (a) =>
      a.task_id === id &&
      (comment
        ? a.comment_id === comment
        : note
          ? a.note_id === note
          : !a.comment_id && !a.note_id),
  );
  if (!images.length) return null;
  return (
    <div className="image-list">
      {images.map((a) => (
        <Preview key={a.id} editable={editable} image={a} />
      ))}
    </div>
  );
}
