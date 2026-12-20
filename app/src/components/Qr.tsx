import { useMemo } from "react";
import QRCode from "qrcode";

/** One SVG path of the dark modules, drawn in currentColor on a transparent ground. */
export function qrPath(text: string): { size: number; d: string } {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const { size, data } = qr.modules;
  let d = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size, d };
}

export function Qr({ text, className, label }: { text: string; className?: string; label?: string }) {
  const { size, d } = useMemo(() => qrPath(text), [text]);
  const q = 2; // quiet zone, in modules
  return (
    <svg
      className={className}
      data-text={text}
      viewBox={`${-q} ${-q} ${size + 2 * q} ${size + 2 * q}`}
      shapeRendering="crispEdges"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={d} fill="currentColor" />
    </svg>
  );
}
