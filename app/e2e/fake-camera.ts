// A fake camera for Chrome: a Y4M video of one QR code on white paper, fed in
// with --use-file-for-fake-video-capture. Chrome opens the file when a page
// starts the camera, so the QR can be written after the browser launches.
import { writeFileSync } from "node:fs";
import QRCode from "qrcode";

const W = 640;
const H = 480;

export function writeQrVideo(path: string, text: string | null, frames = 5) {
  const y = Buffer.alloc(W * H, 235); // white paper
  if (text) {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const px = Math.floor(360 / (n + 8));
    const x0 = Math.floor((W - n * px) / 2);
    const y0 = Math.floor((H - n * px) / 2);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.modules.get(r, c))
          for (let dy = 0; dy < px; dy++) y.fill(16, (y0 + r * px + dy) * W + x0 + c * px, (y0 + r * px + dy) * W + x0 + (c + 1) * px);
  }
  const chroma = Buffer.alloc((W / 2) * (H / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, chroma]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: frames }, () => frame)]));
}

export const cameraArgs = (path: string) => ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${path}`];
