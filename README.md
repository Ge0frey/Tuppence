![Tuppence: prepaid meals as paper tabs](docs/brand/readme-banner.png)

# Tuppence

A pay-it-forward meal wall as a printed poster of tear-off tabs: the vendor's scan redeems each tab on Stellar, and the donor, anywhere, sees that slot go blank.

Cafés already run pay-it-forward walls of prepaid meals, but paper notes stop scaling and shut out remote donors: Rosa's Fresh Pizza's post-it wall fed over 8,500 slices, then grew unreliable past 500 notes ([Square](https://squareup.com/us/en/the-bottom-line/reaching-customers/rosas-fresh-pizza-feeding-the-homeless-one-slice-at-a-time), [WHYY](https://whyy.org/articles/a-philadelphia-pizzeria-sparks-the-spirit-of-giving/)). In Tuppence each vendor's wall contract on Stellar holds donors' money, and each funded meal is a tab on a printed 64-slot poster, with a QR code and a typed code. The person eating hands over the paper tab (no phone, account or ID); the vendor's scan spends it once and pays the vendor, and the donor's live view shows the slot "redeemed today".

**Built for** Stellar Hacks: Full Orbit (SDF, DoraHacks), overall ranking · **Try it:** https://tuppenceapp.pages.dev, or locally `npm ci && npm run demo`, then open http://localhost:5173 · **Demo video:** https://youtu.be/EQDaBwZiODI (4:24) · Runs on Stellar testnet; no keys or wallet needed.

## What works
| Part | Status | Proof |
|---|---|---|
| Start a wall: the factory deploys the vendor's own wall contract | Works on testnet | `create_wall` in `contracts/wall_factory/src/lib.rs`; J1 test |
| Fund meals from a donor link or the poster's QR, with a name and note | Works on testnet, in **demo dollars**: a test token with no value and a public faucet | `contracts/wall/src/lib.rs` (`fund`); `contracts/demo_token` |
| Print the poster: A3 or two A4 PDF, one tab per waiting meal | Works; the PDF's QR codes are decoded in tests | `app/src/lib/pdf.ts`; `app/src/lib/pdf.test.ts`; [`docs/sample-poster.pdf`](docs/sample-poster.pdf) |
| Scan and redeem: camera or typed code, one payout per tab, daily cap | Works on testnet; J1 checks it confirms within 10 s | `redeem`; `app/src/screens/Scanner.tsx` |
| Live donor view: slots go blank "redeemed today", with tx links | Works; updates in seconds | `app/src/screens/Donor.tsx`; J1 test |
| Demo wallets: one click, testnet keys in the browser | Works; labeled "testnet only" | `app/src/lib/keys.ts` |
| Connect your own wallet (Freighter/Varial, xBull, Albedo…) | Works via Stellar Wallets Kit; tested with a stand-in extension | `app/src/lib/ownWallet.ts`; `app/e2e/f14-own-wallet.spec.ts` |
| Community pot: expired tabs feed it; the vendor can only reissue it as meals | Works on testnet (5-minute demo expiry) | `roll_expired`, `issue_community`; `app/e2e/j3-community-pot.spec.ts` |
| Paired scanner phones: redeem within the cap, never withdraw | Works on testnet | `add_scanner`, `remove_scanner`; `app/e2e/j2-paired-scanner.spec.ts` |
| One transaction upgrades every wall | On testnet (a separate proof factory) 2 empty walls went from version 1 to 2; a contract test shows a funded wall keeps its money and slots | [`docs/fleet-proof.md`](docs/fleet-proof.md); `contracts/wall_factory/src/test.rs` |
| A wall paid in Circle's testnet USDC | Works on testnet, made by the Tuppence team: 5 funded, 2 redeemed | [`docs/usdc-wall.md`](docs/usdc-wall.md) |
| Tab info: the page a tab's QR opens, "A prepaid meal." | Works | `app/src/screens/TabInfo.tsx` |
| Proof page: live counts, showcase redemption hashes | At `/proof` | `app/src/screens/Proof.tsx`; [`docs/proof.md`](docs/proof.md) |

**Nothing in the app is simulated:** every wall, payment and redemption is a real Stellar testnet transaction. The showcase wall "Harbour Lane Canteen" (64 funded, 32 redeemed) was made by the Tuppence team with real testnet transactions, and the app labels it "made by the Tuppence team".

## Judging criteria
| Criterion | What we built | Where to look |
|---|---|---|
| Working product: "Does it build, run and do what your README says?" | The whole loop on testnet from one command: start, fund, print, redeem, the slot goes blank, a second scan is refused | `app/e2e/j1-golden-path.spec.ts`; [`docs/proof.md`](docs/proof.md) |
| Innovation: "Is this new for Stellar, or a real twist on a known idea?" | Each meal is a slot, printed as a paper tab that holds no secret: a slot pays once, and only the vendor (or a phone they paired) can redeem it. Every wall runs from one shared executable reference (CAP-85), so one transaction upgrades them all | `redeem`; `create_wall`, `upgrade_walls`; [`docs/fleet-proof.md`](docs/fleet-proof.md) |
| Market fit: "Who is it for, and would they actually use it?" | Vendors already running pay-it-forward walls, and donors who can't visit. No note ceiling, USDC works, the wall has no withdrawal: unredeemed money is only reissued as tabs | the sources above; [`docs/usdc-wall.md`](docs/usdc-wall.md); J3 test |
| Code quality: "Would another developer trust it and build on it?" | Every money rule has a contract test, plus a randomized invariant; generated typed clients; no secrets in the repo | `contracts/wall/src/test.rs`; `app/src/contracts/`; `.env.example` |

## How it works
A wall keeps a 64-bit bitmap per poster. `fund` moves `meals × price` into the wall and marks the next free slots; `redeem` checks the signer (vendor or paired scanner), that the slot is funded, unspent and not moved to the pot, and the daily cap, then flips the bit and pays the vendor. A tab's QR encodes `/t/<wall>/<poster>/<slot>?c=<check letter>`, so a tab carries no key: losing one can't move money, and of a tab and its copies only the first scan pays. Expired slots leave a poster when anyone calls `roll_expired`; until then a late tab still pays.

Each meal's money reaches the vendor's own address the moment the tab is redeemed; on mainnet, walls would pay in USDC, which a Stellar anchor exchanges for local currency (SEP-24).

**Start here:**
1. `contracts/wall/src/lib.rs`: `fund`, `redeem`, `roll_expired`, `issue_community`
2. `contracts/wall_factory/src/lib.rs`: `create_wall` (`ContractExecutable::ExternalRef`, CAP-85) and `upgrade_walls`
3. `app/src/lib/tabcode.ts`: tab URLs, typed codes and their check letter
4. `app/src/screens/Scanner.tsx`: reading a tab and redeeming it
5. `app/src/lib/chain.ts`: sending and confirming transactions

## Testnet contracts
[`docs/proof.md`](docs/proof.md) links each on stellar.expert.

| What | ID |
|---|---|
| Wall factory | `CD42DS2JTDR4N4LMOUTCFKO6PY7FE52GSYZ3OYAR4ONRFFSQREXNW3S7` |
| Demo dollar token | `CBLYXW4CFVFETHDOBJEVPBYNLHMFK4OII3KVWWO52Y2FCSINQH4HYZ74` |
| Showcase wall (64 funded, 32 redeemed) | `CAZQKIMGEE5C6CQAMKN7ML725EKD2O2RTGMSXABAUSKRYTT2QK25IR6U` |
| USDC wall | `CAALE76KDCOJB4HPGLHX43JEONDGCIFTTVJ4GDQ3W4QGWWKCFMJURFUG` |
| Fleet upgrade tx (its proof factory: `docs/fleet-proof.md`) | `ba833a93cb0fb3c90b39854b539515bdd0f30678444a1149831fa35e36eed6d0` |

## What's real
| Part | Mode | On screen |
|---|---|---|
| Walls, funding, redemption, caps, pot, scanners | Real, Stellar testnet | contract IDs on `/proof` |
| Money | Real testnet tokens: demo dollars (no value) or testnet USDC | "demo dollars" / "testnet USDC" on every amount |
| Wallets | Real testnet keys made in the browser, or your own wallet | "Demo wallet, testnet only" |
| Showcase history | Real testnet transactions, made by the Tuppence team | "made by the Tuppence team" |

## Code layout
| Folder | What's in it |
|---|---|
| `contracts/` | Soroban contracts: `wall`, `wall_factory`, `demo_token`, tests in each `src/test.rs` |
| `app/src/screens/`, `app/src/lib/` | One file per screen; chain, tab codes, PDF, scanning, wallets, with unit tests |
| `app/src/contracts/` | Clients generated from the contracts (`npm run contracts:clients`) |
| `app/e2e/` | Playwright tests on testnet; `wallet-standin.ts` plays a wallet extension |
| `scripts/` | Deploy and seed, fleet-upgrade proof, USDC wall, TTL check |

Code and tests use short tags. **F1–F15** are features: F1 start a wall, F2 fund, F3 print, F4 scan and redeem, F5 live view, F6 redemption limits, F7 demo wallets, F8 on-chain proof, F9 notes, F10 community pot, F11 paired scanners, F12 fleet upgrade, F13 USDC wall, F14 your own wallet, F15 tab info. **F4.1** is check 1 of F4. **SC1–SC9** are screens: landing, start a wall, vendor console, scanner, poster, donor view, the printed poster, proof, tab info. **J1–J3** are journeys: the golden path, a vendor with a scanner phone, the community pot.

## Tech stack
Rust and soroban-sdk 30.1.0; React 19, TypeScript, Vite 8; @stellar/stellar-sdk 17.5.0; Stellar Wallets Kit 2.8.0; jsPDF, qrcode; BarcodeDetector with zxing-wasm; cargo test, Vitest, Playwright.

## Built during Full Orbit
Written during the event (opened 2026-12-14) `app/src/contracts/` is generated (by the JS SDK).

## Prerequisites
- Node 22.18 or newer and npm (tested: Node 23.11, npm 11.4, Linux).
- Google Chrome, for the end-to-end tests.
- For contracts only: Rust 1.92 with the `wasm32v1-none` target, Stellar CLI 30.1.

## Setup, environment and run
```bash
npm ci              # exactly what package-lock.json pins
npm run demo        # http://localhost:5173
```
No environment variables are needed (the testnet IDs are committed in `app/src/config/testnet.json`); `.env.example` lists optional overrides and the scripts' keys.

Phone cameras need HTTPS, so on a phone use https://tuppenceapp.pages.dev; on a local run, type the code under each tab's QR. The live site is this repository's `app/dist`, built by Cloudflare Pages (`npm run build`, output `app/dist`).

## Tests
```bash
npm test                 # 43 unit tests: tab codes, PDF QR decoding, scanning, pot, wallets, high fees
npm run test:contracts   # 33 contract tests, including a randomized invariant (needs Rust)
npm run test:e2e         # 8 Playwright tests on testnet: J1–J3, states, own wallet, reload, double tap
```

## Demo
**Watch it:** [the 4:24 demo video](https://youtu.be/EQDaBwZiODI) walks this golden path on the live site, then the Proof page, with chapters.

**Golden path** (the J1 test runs exactly this):
1. **Start a demo wall** → **Create demo wallet** → name it → **Create wall** → **Open your console**.
2. In a second window, open the wall from Home → **Get demo wallet** → a name and note → **Fund 3 meals**.
3. **Print poster** → **Download PDF**: three tabs.
4. In the console, **Scan a tab**: scan tab 2 or type its code → **Redeem**: "Serve the meal."
5. The donor window shows "Slot 2, redeemed today" with its transaction; scanning tab 2 again says "Don't serve."

**If something fails:** type the tab's code; print [`docs/sample-poster.pdf`](docs/sample-poster.pdf) (its QR codes open the live site); the showcase and `/proof` show finished history.

**After a testnet reset:** `npm run contracts:build && npm run deploy:testnet` redeploys and re-seeds, rewriting `app/src/config/testnet.json`.

## Privacy
Nothing about the person eating is recorded: a tab holds no identity; the ledger shows only which slot was redeemed and when. A donor's optional name and note are public. The closest project we found, [Ezwitti](https://github.com/Shefaa-atef/ezwitti), makes recipients sign up and has no ledger, printed wall or donor view.

## Credits and licenses
MIT, see `LICENSE`. Fonts: Bricolage Grotesque and Martian Mono (SIL Open Font License, in `app/public/fonts`). The app's libraries are MIT, except @stellar/stellar-sdk (Apache-2.0).
