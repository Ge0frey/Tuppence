// F3.1: the printed poster. Builds the PDF that SC5 downloads, then decodes
// every QR image the PDF embeds with zxing-wasm (the scanner's own decoder).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { jsPDF } from "jspdf";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { buildPosterPdf, type PdfFonts } from "./pdf";
import { parseTypedCode, tabUrl } from "./tabcode";
import type { SlotView } from "./wall";

const require = createRequire(import.meta.url);
const WALL = "CDDK5GG36Z4UIXJ3KW2KEDAR5PL6E46GYHCAALRDB4TD3TKIUCJLW6TG";
const BASE = "https://tuppence.example";
const fontDir = fileURLToPath(new URL("../../public/fonts/", import.meta.url));
const font = (f: string) => readFileSync(fontDir + f).toString("base64");
let fonts: PdfFonts;
// Every text() call of every new document, recorded through jsPDF's "initialized" event.
let textCalls: { text: string; x: number; y: number }[] = [];
(jsPDF.API as unknown as { events: [string, (this: jsPDF) => void][] }).events.push([
  "initialized",
  function (this: jsPDF) {
    const original = this.text.bind(this);
    this.text = ((t: string | string[], x: number, y: number, ...rest: unknown[]) => {
      for (const line of [t].flat()) textCalls.push({ text: line, x, y });
      return (original as (...a: unknown[]) => jsPDF)(t, x, y, ...rest);
    }) as jsPDF["text"];
  },
]);

beforeAll(async () => {
  const wasm = readFileSync(require.resolve("zxing-wasm/reader/zxing_reader.wasm"));
  await prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) }, fireImmediately: true });
  fonts = { display: font("BricolageGrotesque-CondensedExtraBold.ttf"), text: font("BricolageGrotesque-Regular.ttf"), mono: font("MartianMono-Regular.ttf") };
});

const funding = { id: 1, name: "Ana", note: "Enjoy, from Lisbon", community: false, donor: "G", meals: 3 };
/** Slots 1–3 funded by Ana, slot 2 redeemed today, the rest open. */
const slots: SlotView[] = Array.from({ length: 64 }, (_, i) => {
  const n = i + 1;
  if (n === 1 || n === 3) return { n, status: "funded", yours: false, fund: 0, funding } as unknown as SlotView;
  if (n === 2) return { n, status: "redeemed", yours: false, fund: 0, funding, day: 20807 } as unknown as SlotView;
  return { n, status: "open", yours: false } as SlotView;
});

async function build(paper: "a3" | "a4x2", hiddenNotes?: Set<number>) {
  const images: { data: string; x: number; y: number; w: number; h: number; page: number }[] = [];
  textCalls = [];
  const api = jsPDF.API as unknown as { addImage: (this: jsPDF, ...a: unknown[]) => jsPDF };
  const original = api.addImage;
  const addImage = vi.spyOn(api, "addImage").mockImplementation(function (this: jsPDF, ...a: unknown[]) {
    const [data, , x, y, w, h] = a as [string, string, number, number, number, number];
    images.push({ data, x, y, w, h, page: this.getCurrentPageInfo().pageNumber });
    return original.apply(this, a);
  });
  const doc = await buildPosterPdf({ wallId: WALL, wallName: "Corner Stall", posterId: 1, slots, baseUrl: BASE, printedAt: new Date("2026-12-20T12:00:00Z"), paper, hiddenNotes }, fonts);
  addImage.mockRestore();
  return { doc, images, texts: textCalls };
}

const decode = async (dataUrl: string) => {
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
  const found = await readBarcodes(bytes, { formats: ["QRCode"], tryHarder: true });
  return found.filter((f) => f.isValid).map((f) => f.text);
};

describe("F3.1 printed poster: slots 1–3 funded, slot 2 redeemed", () => {
  it("A3: tabs 1 and 3 decode to their tab URLs, slot 2 is blank, the fund QR opens the donor view", async () => {
    const { doc, images, texts } = await build("a3");
    expect(images).toHaveLength(3); // fund QR + tabs 1 and 3; nothing for spent or open slots
    const decoded = await Promise.all(images.map((i) => decode(i.data)));
    expect(decoded).toEqual([[`${BASE}/w/${WALL}`], [tabUrl(BASE, { wall: WALL, poster: 1, slot: 1 })], [tabUrl(BASE, { wall: WALL, poster: 1, slot: 3 })]]);
    for (const tab of images.slice(1)) {
      expect(tab.w).toBeGreaterThanOrEqual(20); // mm
      expect(tab.h).toBeGreaterThanOrEqual(20);
    }
    // tab 1 sits in the first column, tab 3 two columns right, slot 2's column between them holds no image
    const colW = (297 - 20) / 8;
    expect(Math.floor((images[1].x - 10) / colW)).toBe(0);
    expect(Math.floor((images[2].x - 10) / colW)).toBe(2);
    // the typed codes printed under the QRs pass the check; slot 2 prints none
    const codes = texts.map((t) => t.text).filter((t) => /^\d+-\d+-[A-Z0-9]$/.test(t));
    expect(codes.map((c) => c.split("-")[1])).toEqual(["1", "3"]);
    for (const c of codes) expect(parseTypedCode(WALL, c).ok).toBe(true);
    // the donor's name and note print with each tab
    expect(texts.filter((t) => t.text.includes("Ana")).length).toBeGreaterThanOrEqual(2);
    // the PDF itself embeds exactly those three images
    expect((doc.output().match(/\/Subtype \/Image/g) ?? []).length).toBe(3);
    expect(texts.some((t) => t.text.startsWith("Poster 1 · printed 20 Dec 2026 · CDDK…W6TG · Testnet demo"))).toBe(true);
  }, 30_000);

  it("two A4 sheets: the same tabs decode on sheet 1; each sheet carries the fund QR", async () => {
    const { doc, images } = await build("a4x2");
    expect(doc.getNumberOfPages()).toBe(2);
    const decoded = await Promise.all(images.map((i) => decode(i.data)));
    const fund = `${BASE}/w/${WALL}`;
    expect(decoded.flat()).toEqual([fund, tabUrl(BASE, { wall: WALL, poster: 1, slot: 1 }), tabUrl(BASE, { wall: WALL, poster: 1, slot: 3 }), fund]);
    expect(images.map((i) => i.page)).toEqual([1, 1, 1, 2]);
    expect(images.slice(1, 3).every((i) => i.w >= 20 && i.h >= 20)).toBe(true);
  }, 30_000);
});

describe("F9 notes on tabs", () => {
  const printed = (texts: { text: string }[]) => texts.map((t) => t.text).join(" ").replace(/\s+/g, " ");

  it("F9.1 the donor's name and note print on each of their tabs", async () => {
    const { texts } = await build("a3");
    const all = printed(texts);
    expect(all.match(/Enjoy, from Lisbon/g)?.length).toBe(2); // tabs 1 and 3; spent slot 2 prints nothing
    expect(all.match(/Ana/g)?.length).toBe(2);
  }, 30_000);

  it("F9.2 a note left off this print: the name stays, the note is gone", async () => {
    const { texts } = await build("a3", new Set([1]));
    const all = printed(texts);
    expect(all).not.toContain("Enjoy");
    expect(all.match(/Ana/g)?.length).toBe(2);
  }, 30_000);
});
