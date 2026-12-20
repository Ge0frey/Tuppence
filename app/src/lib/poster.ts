// Poster facts shared by the preview and the PDF builder (kept apart from jsPDF,
// which loads only when a PDF is built).
import type { SlotView } from "./wall";

export type Paper = "a3" | "a4x2";

export const LINE = "Take a tab. Hand it at the counter. A meal is already paid for.";

export const posterFileName = (wallName: string, posterId: number) =>
  `tuppence-${wallName.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "wall"}-poster-${posterId}.pdf`;

/** Funded, unspent slots: the tabs a print carries. */
export const printableTabs = (slots: SlotView[]) => slots.filter((s) => s.status === "funded").length;
