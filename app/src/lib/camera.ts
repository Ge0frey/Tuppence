// QR reading from the camera. Uses the browser's own BarcodeDetector where it
// reads QR codes (Chrome on Android, Safari on macOS), else the zxing-wasm
// ponyfill, whose wasm is served from this app (no third-party CDN).
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";

export interface QrDetector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

let detector: Promise<QrDetector> | null = null;

export function qrDetector(): Promise<QrDetector> {
  detector ??= (async () => {
    const Native = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): QrDetector; getSupportedFormats?(): Promise<string[]> } }).BarcodeDetector;
    const formats: string[] = (await Native?.getSupportedFormats?.().catch(() => [] as string[])) ?? [];
    if (Native && formats.includes("qr_code")) return new Native({ formats: ["qr_code"] });
    const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
    await prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) },
      fireImmediately: true,
    });
    return new BarcodeDetector({ formats: ["qr_code"] });
  })().catch((e) => {
    detector = null;
    throw e;
  });
  return detector;
}

export type CameraState = "starting" | "live" | "denied" | "none" | "insecure";

/** Why the camera can't start before even asking, if it can't. */
export function cameraBlocked(): CameraState | null {
  if (!window.isSecureContext) return "insecure";
  if (!navigator.mediaDevices?.getUserMedia) return "none";
  return null;
}
