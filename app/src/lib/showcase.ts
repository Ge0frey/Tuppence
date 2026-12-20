// The showcase wall's hero tab. The deploy-and-seed script funds exactly this
// tab on the showcase wall (poster 1, slot 2), so the landing's hero is a real,
// seeded funding; the wall's other seeded fundings are read from the chain.
export const SHOWCASE_HERO = {
  poster: 1,
  slot: 2,
  name: "Ana",
  note: "Enjoy, from Lisbon.",
  price: 5,
  fund: 0,
} as const;
