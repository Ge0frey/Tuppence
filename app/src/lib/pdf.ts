// The printed poster (SC7), built in the browser. White stock, black ink only:
// a funding's color becomes its donor's name and note. Each funded, unspent slot
// is a tear-off tab with a QR of its tab URL (at least 20 mm wide), the typed
// code and the donor line; spent or moved slots print blank; open slots say so.
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { shortId } from "./explorer";
import { tabCode, tabUrl } from "./tabcode";
import { LINE, type Paper } from "./poster";
import { shorten, whoLine, type SlotView } from "./wall";

export interface PosterInput {
  wallId: string;
  wallName: string;
  posterId: number;
  slots: SlotView[];
  /** Base URL printed into the QR codes. */
  baseUrl: string;
  printedAt: Date;
  /** Funding ids whose note is left off this print (the name stays). */
  hiddenNotes?: Set<number>;
  paper?: Paper;
}

/** Static TTF cuts, base64: display (condensed extra bold), text (regular), mono. */
export interface PdfFonts {
  display: string;
  text: string;
  mono: string;
}

const QR_MM = 20.5;
const INK: [number, number, number] = [17, 17, 17];
const GREY: [number, number, number] = [110, 110, 110];

function slotText(s: SlotView, hidden?: Set<number>): string {
  const f = s.funding;
  if (!f) return "";
  if (hidden?.has(f.id)) return f.community ? "Community tab" : f.name;
  return whoLine(f);
}

const qrPng = (text: string) => QRCode.toDataURL(text, { errorCorrectionLevel: "M", margin: 0, scale: 10, type: "image/png" });

export async function buildPosterPdf(input: PosterInput, fonts: PdfFonts): Promise<jsPDF> {
  const paper = input.paper ?? "a3";
  const doc = new jsPDF({ unit: "mm", format: paper === "a3" ? "a3" : "a4", orientation: "portrait", compress: true });
  doc.addFileToVFS("BricolageGrotesque-CondensedExtraBold.ttf", fonts.display);
  doc.addFont("BricolageGrotesque-CondensedExtraBold.ttf", "BricolageDisplay", "normal");
  doc.addFileToVFS("BricolageGrotesque-Regular.ttf", fonts.text);
  doc.addFont("BricolageGrotesque-Regular.ttf", "Bricolage", "normal");
  doc.addFileToVFS("MartianMono-Regular.ttf", fonts.mono);
  doc.addFont("MartianMono-Regular.ttf", "MartianMono", "normal");
  doc.setProperties({ title: `${input.wallName} · poster ${input.posterId}`, creator: "Tuppence" });

  const fundUrl = `${input.baseUrl.replace(/\/+$/, "")}/w/${input.wallId}`;
  const fundQr = await qrPng(fundUrl);
  const printed = input.printedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const footer = `Poster ${input.posterId} · printed ${printed} · ${shortId(input.wallId)} · Testnet demo`;
  const tabQrs = new Map<number, string>();
  for (const s of input.slots) {
    if (s.status === "funded") tabQrs.set(s.n, await qrPng(tabUrl(input.baseUrl, { wall: input.wallId, poster: input.posterId, slot: s.n })));
  }

  const pages = paper === "a3" ? [input.slots] : [input.slots.slice(0, 32), input.slots.slice(32, 64)];
  pages.forEach((slots, pageIndex) => {
    if (pageIndex > 0) doc.addPage();
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const m = 10;
    const big = paper === "a3";
    const fundSize = big ? 30 : 22;

    // Head: wall name, the line for the person eating, and "Fund a meal" for passers-by.
    doc.setTextColor(...INK);
    doc.setFont("BricolageDisplay", "normal");
    doc.setFontSize(big ? 40 : 26);
    const nameWidth = W - 2 * m - fundSize - 8;
    doc.text(doc.splitTextToSize(input.wallName, nameWidth)[0], m, m + (big ? 13 : 9));
    doc.setFont("Bricolage", "normal");
    doc.setFontSize(big ? 15 : 10.5);
    doc.text(doc.splitTextToSize(LINE, nameWidth * (big ? 0.8 : 1)), m, m + (big ? 22 : 16));
    doc.addImage(fundQr, "PNG", W - m - fundSize, m, fundSize, fundSize);
    doc.setFontSize(big ? 10 : 8);
    doc.text("Fund a meal", W - m - fundSize / 2, m + fundSize + (big ? 4.5 : 3.8), { align: "center" });

    const top = m + fundSize + (big ? 9 : 7);
    const bottom = H - m - 6;
    const cols = big ? 8 : 4;
    const rows = 8;
    const cw = (W - 2 * m) / cols;
    const ch = (bottom - top) / rows;
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.15);

    slots.forEach((s, i) => {
      const x = m + (i % cols) * cw;
      const y = top + Math.floor(i / cols) * ch;
      doc.rect(x, y, cw, ch);
      const code = tabCode({ wall: input.wallId, poster: input.posterId, slot: s.n });
      if (s.status === "funded") {
        const who = shorten(slotText(s, input.hiddenNotes), 40);
        doc.setTextColor(...INK);
        if (big) {
          doc.setFont("BricolageDisplay", "normal");
          doc.setFontSize(13);
          doc.text(String(s.n), x + 2, y + 5.5);
          doc.addImage(tabQrs.get(s.n)!, "PNG", x + (cw - QR_MM) / 2, y + 7, QR_MM, QR_MM);
          doc.setFont("MartianMono", "normal");
          doc.setFontSize(7.5);
          doc.text(code, x + cw / 2, y + 7 + QR_MM + 4, { align: "center" });
          if (who) {
            doc.setFont("Bricolage", "normal");
            doc.setFontSize(6.5);
            doc.text(doc.splitTextToSize(who, cw - 4).slice(0, 2), x + cw / 2, y + 7 + QR_MM + 8, { align: "center" });
          }
        } else {
          doc.addImage(tabQrs.get(s.n)!, "PNG", x + 2.5, y + (ch - QR_MM) / 2, QR_MM, QR_MM);
          const tx = x + QR_MM + 5.5;
          const tw = cw - QR_MM - 7.5;
          doc.setFont("BricolageDisplay", "normal");
          doc.setFontSize(12);
          doc.text(String(s.n), tx, y + 6.5);
          doc.setFont("MartianMono", "normal");
          doc.setFontSize(7);
          doc.text(code, tx, y + 11);
          if (who) {
            doc.setFont("Bricolage", "normal");
            doc.setFontSize(6);
            doc.text(doc.splitTextToSize(who, tw).slice(0, 4), tx, y + 15);
          }
        }
      } else if (s.status === "open") {
        doc.setTextColor(...GREY);
        doc.setFont("Bricolage", "normal");
        doc.setFontSize(8);
        doc.text(String(s.n), x + 2, y + 5);
        doc.setFontSize(6.5);
        doc.text("open for a donor", x + 2 + doc.getTextWidth(String(s.n)) + 1.5, y + 5);
      }
      // Redeemed and moved slots stay blank: a spent tab's space never prints again.
    });

    doc.setTextColor(...INK);
    doc.setFont("Bricolage", "normal");
    doc.setFontSize(big ? 9 : 8);
    doc.text(paper === "a4x2" ? `${footer} · sheet ${pageIndex + 1} of 2` : footer, m, H - m);
  });
  return doc;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

let fontCache: Promise<PdfFonts> | null = null;

/** Fetches the static TTF cuts served from /fonts (cached for the session). */
export function loadPdfFonts(): Promise<PdfFonts> {
  fontCache ??= (async () => {
    const get = async (f: string) => {
      const r = await fetch(`/fonts/${f}`);
      if (!r.ok) throw new Error(`Font ${f} failed to load`);
      return toBase64(await r.arrayBuffer());
    };
    const [display, text, mono] = await Promise.all([
      get("BricolageGrotesque-CondensedExtraBold.ttf"),
      get("BricolageGrotesque-Regular.ttf"),
      get("MartianMono-Regular.ttf"),
    ]);
    return { display, text, mono };
  })().catch((e) => {
    fontCache = null;
    throw e;
  });
  return fontCache;
}
