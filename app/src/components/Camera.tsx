import { useEffect, useRef, useState } from "react";
import { cameraBlocked, qrDetector, type CameraState } from "../lib/camera";

const SCAN_EVERY_MS = 150;

/**
 * The live camera with a QR reader. The stream stays open while mounted;
 * `scanning` pauses reading (while a tab is checked or a verdict shows).
 */
export function Camera({ scanning, hint, onCode, onState }: { scanning: boolean; hint: string; onCode: (raw: string) => void; onState: (s: CameraState) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("starting");
  const live = useRef({ scanning, onCode });
  live.current = { scanning, onCode };

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const report = (s: CameraState) => {
      if (stopped) return;
      setState(s);
      onState(s);
    };
    const blocked = cameraBlocked();
    if (blocked) {
      report(blocked);
      return;
    }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (e) {
        report((e as DOMException).name === "NotAllowedError" || (e as DOMException).name === "SecurityError" ? "denied" : "none");
        return;
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const reader = await qrDetector().catch(() => null);
      if (!reader) {
        report("none");
        return;
      }
      report("live");
      const tick = async () => {
        if (stopped) return;
        const v = video.current;
        if (live.current.scanning && v && v.readyState >= 2) {
          try {
            const [hit] = await reader.detect(v);
            if (hit?.rawValue && !stopped && live.current.scanning) live.current.onCode(hit.rawValue);
          } catch {
            // a frame that can't be read; try the next one
          }
        }
        timer = setTimeout(tick, SCAN_EVERY_MS);
      };
      tick();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // The stream lives as long as the component; onState is read once per mount.
  }, []);

  const off = state === "denied" || state === "none" || state === "insecure";
  if (off) return null;
  return (
    <div className={`cam-view${scanning ? "" : " cam-view--busy"}${state === "live" ? " cam-view--live" : ""}`}>
      <video ref={video} className="cam-video" muted playsInline aria-hidden="true" />
      <span className="cam-reticle" aria-hidden="true" />
      <p className="cam-hint" aria-live="polite">{state === "starting" ? "Starting camera…" : hint}</p>
    </div>
  );
}
