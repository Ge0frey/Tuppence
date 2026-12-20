// The seeded showcase wall: who funds which slots, and which slots get eaten.
// Everything here is seeded by the Tuppence team and labeled so in the app;
// the transactions it produces are real testnet transactions.
import { SHOWCASE_HERO } from "../../app/src/lib/showcase.ts";

export const SHOWCASE = {
  name: "Harbour Lane Canteen",
  price: 5,
  dailyCap: 40, // room to redeem 32 in one day
  expirySecs: 60 * 86_400, // tabs stay redeemable through judging
  fundings: [
    { name: SHOWCASE_HERO.name, note: SHOWCASE_HERO.note, meals: 3 },
    { name: "Kofi", note: "Lunch is on me today.", meals: 5 },
    { name: "", note: "", meals: 4 },
    { name: "Mei", note: "For whoever needs it most.", meals: 6 },
    { name: "Tom", note: "Have the soup, it’s great.", meals: 2 },
    { name: "Priya", note: "From the night shift crew.", meals: 8 },
    { name: "", note: "Pass it on.", meals: 3 },
    { name: "Lucas", note: "A good meal, on a good day.", meals: 10 },
    { name: "Amara", note: "With love from Lagos.", meals: 5 },
    { name: "Jonas", note: "", meals: 4 },
    { name: "Sofia", note: "Eat well, friend.", meals: 7 },
    { name: "", note: "", meals: 7 },
  ],
  /** 32 of the 64 slots, never the landing's hero tab (slot 2), which stays waiting. */
  redeem: [1, 3, 4, 5, 7, 9, 10, 13, 14, 16, 19, 21, 22, 24, 25, 27, 30, 32, 33, 35, 36, 38, 41, 42, 44, 47, 49, 51, 53, 56, 58, 61],
};

// The landing tells this tab's story: keep the seed and the hero in step.
const total = SHOWCASE.fundings.reduce((n, f) => n + f.meals, 0);
const first = SHOWCASE.fundings[0];
if (total !== 64) throw new Error(`the showcase must fill 64 slots, not ${total}`);
if (SHOWCASE.redeem.length !== 32 || SHOWCASE.redeem.includes(SHOWCASE_HERO.slot)) throw new Error("redeem 32 slots, never the hero's");
if (first.name !== SHOWCASE_HERO.name || first.note !== SHOWCASE_HERO.note || first.meals < SHOWCASE_HERO.slot || SHOWCASE.price !== SHOWCASE_HERO.price) {
  throw new Error("funding 1 must be the landing's hero tab");
}
