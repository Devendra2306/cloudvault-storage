import { useEffect, useRef, useState } from "react";
import { downloadFileWithProgress } from "../lib/api.js";
import { fileIcon } from "../lib/fileTypes.js";

export default function AuthenticatedImage({ fileId, token, alt, mimeType }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !token) return;
    const controller = new AbortController();
    let objectUrl;
    setSrc(null);
    setFailed(false);

    async function load() {
      const source = await downloadFileWithProgress(fileId, token, {
        disposition: "preview",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      let thumbnail = source;
      if (mimeType === "application/pdf") {
        const { makePdfThumbnail } = await import("../lib/pdfThumbnail.js");
        thumbnail = await makePdfThumbnail(source);
      }
      if (!thumbnail || controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(thumbnail);
      setSrc(objectUrl);
    }

    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId, mimeType, token, visible]);

  return (
    <div ref={ref} className="file-thumbnail">
      {src && !failed ? (
        <img src={src} alt={alt} onError={() => setFailed(true)} />
      ) : (
        <span style={{ fontSize: 44 }}>{fileIcon(mimeType)}</span>
      )}
    </div>
  );
}
