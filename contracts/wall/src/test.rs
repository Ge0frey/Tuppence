extern crate std;

use super::*;
use demo_token::{DemoToken, DemoTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env, String,
};

const UNIT: i128 = 10_000_000;
const PRICE: i128 = 5 * UNIT;
const FIVE_MINUTES: u64 = 300;
const DAY: u64 = 86_400;

struct World {
    env: Env,
    wall: WallClient<'static>,
    wall_id: Address,
    token: TokenClient<'static>,
    vendor: Address,
}

fn text(env: &Env, s: &str) -> String {
    String::from_str(env, s)
}

/// A wall priced at 5 demo dollars, paid in the demo token.
fn world(cap: u32, expiry: u64) -> (World, DemoTokenClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_797_675_675);
    let token_id = env.register(DemoToken, ());
    let vendor = Address::generate(&env);
    let wall_id = env.register(
        Wall,
        (
            vendor.clone(),
            token_id.clone(),
            text(&env, "Corner Stall"),
            PRICE,
            cap,
            expiry,
        ),
    );
    let w = World {
        wall: WallClient::new(&env, &wall_id),
        token: TokenClient::new(&env, &token_id),
        wall_id,
        vendor,
        env: env.clone(),
    };
    (w, DemoTokenClient::new(&env, &token_id))
}

/// A wall paid in a Stellar Asset Contract (how the USDC wall runs).
fn sac_world(cap: u32, expiry: u64) -> (World, StellarAssetClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_797_675_675);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let vendor = Address::generate(&env);
    let wall_id = env.register(
        Wall,
        (
            vendor.clone(),
            sac.address(),
            text(&env, "USDC Stall"),
            PRICE,
            cap,
            expiry,
        ),
    );
    let w = World {
        wall: WallClient::new(&env, &wall_id),
        token: TokenClient::new(&env, &sac.address()),
        wall_id,
        vendor,
        env: env.clone(),
    };
    (w, StellarAssetClient::new(&env, &sac.address()))
}

fn funded_donor(w: &World, faucet: &DemoTokenClient) -> Address {
    let donor = Address::generate(&w.env);
    faucet.faucet(&donor);
    donor
}

/// The wall's balance equals the price of every funded, unspent, unmoved slot
/// plus the pot.
fn assert_invariant(w: &World) {
    let cfg = w.wall.config();
    let mut owed = cfg.pot;
    for id in 1..=cfg.poster_count {
        let p = w.wall.poster_view(&id).poster;
        assert_eq!(p.redeemed & p.moved, 0, "a slot is both redeemed and moved");
        let spent = (p.redeemed | p.moved).count_ones();
        owed += p.price * (p.filled - spent) as i128;
    }
    assert_eq!(w.token.balance(&w.wall_id), owed);
}

#[test]
fn constructor_stores_config_and_an_empty_first_poster() {
    let (w, _) = world(20, FIVE_MINUTES);
    let cfg = w.wall.config();
    assert_eq!(cfg.vendor, w.vendor);
    assert_eq!(cfg.name, text(&w.env, "Corner Stall"));
    assert_eq!(cfg.meal_price, PRICE);
    assert_eq!(cfg.daily_cap, 20);
    assert_eq!(cfg.poster_count, 1);
    let v = w.wall.poster_view(&1);
    assert_eq!(v.poster.filled, 0);
    assert_eq!(v.fundings.len(), 0);
    assert_eq!(w.wall.version(), 1);
}

#[test]
fn f1_2_constructor_refuses_bad_config() {
    let env = Env::default();
    let vendor = Address::generate(&env);
    let token = Address::generate(&env);
    let name = text(&env, "Corner Stall");
    let bad = [
        (name.clone(), 0i128, 20u32, FIVE_MINUTES),
        (name.clone(), PRICE, 0, FIVE_MINUTES),
        (name.clone(), PRICE, 201, FIVE_MINUTES),
        (text(&env, ""), PRICE, 20, FIVE_MINUTES),
        (text(&env, "A wall name that is far too long!"), PRICE, 20, FIVE_MINUTES),
        (name.clone(), PRICE, 20, 0),
    ];
    for (n, price, cap, expiry) in bad {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(Wall, (vendor.clone(), token.clone(), n, price, cap, expiry))
        }));
        assert!(r.is_err(), "config should be refused");
    }
}

#[test]
fn f2_1_funding_three_meals_takes_slots_1_to_3() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    let id = w
        .wall
        .fund(&donor, &3, &text(&w.env, "Ana"), &text(&w.env, "Enjoy, from Lisbon"));
    assert_eq!(id, 1);
    assert_eq!(w.token.balance(&donor), 85 * UNIT);
    assert_eq!(w.token.balance(&w.wall_id), 15 * UNIT);
    let v = w.wall.poster_view(&1);
    assert_eq!(v.poster.filled, 3);
    for s in v.poster.slots.iter() {
        assert_eq!(s.funding, 1);
    }
    let f = v.fundings.get(0).unwrap();
    assert_eq!((f.poster, f.first_slot, f.count), (1, 0, 3));
    assert_eq!(f.donor, donor);
    assert_eq!(f.note, text(&w.env, "Enjoy, from Lisbon"));
    assert!(!f.community);
    assert_invariant(&w);
}

#[test]
fn f2_2_funding_spills_onto_a_new_poster_at_64() {
    let (w, minter) = sac_world(20, FIVE_MINUTES);
    let donor = Address::generate(&w.env);
    minter.mint(&donor, &(1_000 * UNIT));
    for _ in 0..6 {
        w.wall.fund(&donor, &10, &text(&w.env, ""), &text(&w.env, ""));
    }
    w.wall.fund(&donor, &2, &text(&w.env, ""), &text(&w.env, ""));
    assert_eq!(w.wall.poster_view(&1).poster.filled, 62);
    let id = w.wall.fund(&donor, &3, &text(&w.env, "Bo"), &text(&w.env, ""));
    let p1 = w.wall.poster_view(&1);
    let p2 = w.wall.poster_view(&2);
    assert_eq!(p1.poster.filled, 64);
    assert_eq!(p1.poster.slots.get(62).unwrap().funding, id);
    assert_eq!(p1.poster.slots.get(63).unwrap().funding, id);
    assert_eq!(p2.poster.filled, 1);
    assert_eq!(p2.poster.slots.get(0).unwrap().funding, id);
    assert_eq!(w.wall.config().poster_count, 2);
    let f = p2.fundings.get(0).unwrap();
    assert_eq!((f.poster, f.first_slot, f.count), (1, 62, 3));
    assert_invariant(&w);
}

#[test]
fn f2_3_funding_more_than_the_balance_is_refused() {
    let (w, minter) = sac_world(20, FIVE_MINUTES);
    let donor = Address::generate(&w.env);
    minter.mint(&donor, &(10 * UNIT));
    let r = w.wall.try_fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    assert_eq!(r, Err(Ok(WallError::TooFewFunds.into())));
    assert_eq!(w.token.balance(&donor), 10 * UNIT);
    assert_eq!(w.wall.poster_view(&1).poster.filled, 0);
}

#[test]
fn fund_refuses_bad_meal_counts() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    let e = text(&w.env, "");
    assert_eq!(w.wall.try_fund(&donor, &0, &e, &e), Err(Ok(WallError::BadAmount.into())));
    assert_eq!(w.wall.try_fund(&donor, &11, &e, &e), Err(Ok(WallError::BadAmount.into())));
}

#[test]
fn f9_3_notes_over_80_and_names_over_24_are_refused() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    let e = text(&w.env, "");
    let note_80 = "n".repeat(80);
    let note_81 = "n".repeat(81);
    let name_25 = "a".repeat(25);
    assert_eq!(
        w.wall.try_fund(&donor, &1, &e, &text(&w.env, &note_81)),
        Err(Ok(WallError::TextTooLong.into()))
    );
    assert_eq!(
        w.wall.try_fund(&donor, &1, &text(&w.env, &name_25), &e),
        Err(Ok(WallError::TextTooLong.into()))
    );
    assert_eq!(w.wall.fund(&donor, &1, &e, &text(&w.env, &note_80)), 1);
}

#[test]
fn f4_redeem_pays_the_vendor_and_sets_the_bit() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, "Ana"), &text(&w.env, ""));
    w.wall.redeem(&w.vendor, &1, &1);
    assert_eq!(w.token.balance(&w.vendor), PRICE);
    assert_eq!(w.token.balance(&w.wall_id), 10 * UNIT);
    let p = w.wall.poster_view(&1).poster;
    assert_eq!(p.redeemed, 0b010);
    let day = (w.env.ledger().timestamp() / DAY) as u32;
    assert_eq!(p.slots.get(1).unwrap().redeemed_day, day);
    assert_eq!(w.wall.config().redeemed_today, 1);
    assert_invariant(&w);
}

#[test]
fn redeem_requires_the_signers_auth() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &1, &text(&w.env, ""), &text(&w.env, ""));
    w.wall.redeem(&w.vendor, &1, &0);
    let auths = w.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, w.vendor);
}

#[test]
fn f6_1_a_second_redeem_fails_and_moves_no_tokens() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    w.wall.redeem(&w.vendor, &1, &1);
    let vendor_before = w.token.balance(&w.vendor);
    let wall_before = w.token.balance(&w.wall_id);
    assert_eq!(w.wall.try_redeem(&w.vendor, &1, &1), Err(Ok(WallError::AlreadyRedeemed.into())));
    assert_eq!(w.token.balance(&w.vendor), vendor_before);
    assert_eq!(w.token.balance(&w.wall_id), wall_before);
    assert_eq!(w.wall.config().redeemed_today, 1);
}

#[test]
fn f6_2_a_stranger_gets_not_authorized() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    let stranger = Address::generate(&w.env);
    assert_eq!(w.wall.try_redeem(&stranger, &1, &0), Err(Ok(WallError::NotAuthorized.into())));
    assert_eq!(w.wall.try_redeem(&donor, &1, &0), Err(Ok(WallError::NotAuthorized.into())));
    assert_eq!(w.wall.poster_view(&1).poster.redeemed, 0);
}

#[test]
fn f6_3_the_daily_cap_holds_until_the_next_utc_day() {
    let (w, faucet) = world(2, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    w.wall.redeem(&w.vendor, &1, &0);
    w.wall.redeem(&w.vendor, &1, &1);
    assert_eq!(w.wall.try_redeem(&w.vendor, &1, &2), Err(Ok(WallError::DailyCapReached.into())));
    w.env.ledger().with_mut(|l| l.timestamp += DAY);
    w.wall.redeem(&w.vendor, &1, &2);
    assert_eq!(w.wall.config().redeemed_today, 1);
    assert_invariant(&w);
}

#[test]
fn redeem_refuses_unfunded_slots_and_missing_posters() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    assert_eq!(w.wall.try_redeem(&w.vendor, &1, &3), Err(Ok(WallError::NotFunded.into())));
    assert_eq!(w.wall.try_redeem(&w.vendor, &2, &0), Err(Ok(WallError::BadPoster.into())));
    assert_eq!(w.wall.try_poster_view(&9), Err(Ok(WallError::BadPoster.into())));
}

#[test]
fn f10_1_expired_slots_move_to_the_pot_and_are_refused() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    assert_eq!(w.wall.try_roll_expired(&1), Err(Ok(WallError::NothingToRoll.into())));
    w.env.ledger().with_mut(|l| l.timestamp += 6 * 60);
    assert_eq!(w.wall.roll_expired(&1), 3);
    assert_eq!(w.wall.config().pot, 3 * PRICE);
    assert_eq!(w.wall.poster_view(&1).poster.moved, 0b111);
    assert_eq!(w.wall.try_redeem(&w.vendor, &1, &0), Err(Ok(WallError::Expired.into())));
    assert_eq!(w.wall.try_roll_expired(&1), Err(Ok(WallError::NothingToRoll.into())));
    assert_invariant(&w);
}

#[test]
fn roll_skips_redeemed_and_unexpired_slots() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &2, &text(&w.env, ""), &text(&w.env, ""));
    w.wall.redeem(&w.vendor, &1, &0);
    w.env.ledger().with_mut(|l| l.timestamp += 4 * 60);
    w.wall.fund(&donor, &1, &text(&w.env, ""), &text(&w.env, ""));
    w.env.ledger().with_mut(|l| l.timestamp += 2 * 60);
    assert_eq!(w.wall.roll_expired(&1), 1);
    assert_eq!(w.wall.poster_view(&1).poster.moved, 0b010);
    assert_invariant(&w);
}

#[test]
fn f10_2_community_tabs_empty_the_pot_into_slots() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    w.env.ledger().with_mut(|l| l.timestamp += 6 * 60);
    w.wall.roll_expired(&1);
    assert_eq!(w.wall.try_issue_community(&4), Err(Ok(WallError::PotTooSmall.into())));
    let id = w.wall.issue_community(&3);
    assert_eq!(w.wall.config().pot, 0);
    let v = w.wall.poster_view(&1);
    assert_eq!(v.poster.filled, 6);
    let f = v.fundings.get(1).unwrap();
    assert_eq!(f.id, id);
    assert!(f.community);
    assert_eq!(f.donor, w.wall_id);
    w.wall.redeem(&w.vendor, &1, &3);
    assert_eq!(w.token.balance(&w.vendor), PRICE);
    assert_invariant(&w);
}

#[test]
fn f10_3_the_vendor_cannot_withdraw_the_pot() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &3, &text(&w.env, ""), &text(&w.env, ""));
    w.env.ledger().with_mut(|l| l.timestamp += 6 * 60);
    w.wall.roll_expired(&1);
    // Every vendor-only call leaves the vendor's balance untouched: pot value
    // becomes slots, and slots pay out only one meal price per redemption.
    w.wall.issue_community(&3);
    let scanner = Address::generate(&w.env);
    w.wall.add_scanner(&scanner);
    w.wall.remove_scanner(&scanner);
    assert_eq!(w.token.balance(&w.vendor), 0);
    assert_eq!(w.token.balance(&w.wall_id), 15 * UNIT);
    assert_invariant(&w);
}

#[test]
fn f11_1_a_paired_scanner_redeems_and_the_vendor_is_paid() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &2, &text(&w.env, ""), &text(&w.env, ""));
    let scanner = Address::generate(&w.env);
    w.wall.add_scanner(&scanner);
    w.wall.add_scanner(&scanner);
    assert_eq!(w.wall.config().scanners.len(), 1);
    w.wall.redeem(&scanner, &1, &0);
    assert_eq!(w.token.balance(&w.vendor), PRICE);
    assert_eq!(w.token.balance(&scanner), 0);
    assert_invariant(&w);
}

#[test]
fn f11_2_a_revoked_scanner_gets_not_authorized() {
    let (w, faucet) = world(20, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &2, &text(&w.env, ""), &text(&w.env, ""));
    let scanner = Address::generate(&w.env);
    w.wall.add_scanner(&scanner);
    w.wall.redeem(&scanner, &1, &0);
    w.wall.remove_scanner(&scanner);
    assert_eq!(w.wall.try_redeem(&scanner, &1, &1), Err(Ok(WallError::NotAuthorized.into())));
}

#[test]
fn scanners_share_the_daily_cap() {
    let (w, faucet) = world(1, FIVE_MINUTES);
    let donor = funded_donor(&w, &faucet);
    w.wall.fund(&donor, &2, &text(&w.env, ""), &text(&w.env, ""));
    let scanner = Address::generate(&w.env);
    w.wall.add_scanner(&scanner);
    w.wall.redeem(&scanner, &1, &0);
    assert_eq!(w.wall.try_redeem(&w.vendor, &1, &1), Err(Ok(WallError::DailyCapReached.into())));
}

#[test]
fn f13_2_the_wall_runs_against_a_stellar_asset_contract() {
    let (w, minter) = sac_world(20, FIVE_MINUTES);
    let donor = Address::generate(&w.env);
    minter.mint(&donor, &(100 * UNIT));
    w.wall.fund(&donor, &3, &text(&w.env, "Ana"), &text(&w.env, ""));
    assert_eq!(w.token.balance(&donor), 85 * UNIT);
    w.wall.redeem(&w.vendor, &1, &1);
    assert_eq!(w.token.balance(&w.vendor), PRICE);
    assert_eq!(w.wall.try_redeem(&w.vendor, &1, &1), Err(Ok(WallError::AlreadyRedeemed.into())));
    assert_invariant(&w);
}

/// A small deterministic generator, so a failing sequence can be replayed.
struct Lcg(u64);
impl Lcg {
    fn next(&mut self, n: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) % n
    }
}

#[test]
fn f6_4_random_sequences_keep_the_balance_invariant() {
    for seed in 1..=6u64 {
        let (w, minter) = sac_world(20, FIVE_MINUTES);
        let donors: std::vec::Vec<Address> = (0..3).map(|_| Address::generate(&w.env)).collect();
        for d in &donors {
            minter.mint(d, &(100_000 * UNIT));
        }
        let scanner = Address::generate(&w.env);
        w.wall.add_scanner(&scanner);
        let mut rng = Lcg(seed);
        let e = text(&w.env, "");
        for _ in 0..120 {
            let cfg = w.wall.config();
            match rng.next(6) {
                0 | 1 => {
                    let d = &donors[rng.next(3) as usize];
                    let meals = 1 + rng.next(10) as u32;
                    w.wall.fund(d, &meals, &e, &e);
                }
                2 => {
                    let by = if rng.next(2) == 0 { &w.vendor } else { &scanner };
                    let poster = 1 + rng.next(cfg.poster_count as u64) as u32;
                    let slot = rng.next(64) as u32;
                    let before = w.token.balance(&w.vendor);
                    match w.wall.try_redeem(by, &poster, &slot) {
                        Ok(_) => assert_eq!(w.token.balance(&w.vendor), before + PRICE),
                        Err(_) => assert_eq!(w.token.balance(&w.vendor), before),
                    }
                }
                3 => {
                    let poster = 1 + rng.next(cfg.poster_count as u64) as u32;
                    let _ = w.wall.try_roll_expired(&poster);
                }
                4 => {
                    let meals = 1 + rng.next(8) as u32;
                    let _ = w.wall.try_issue_community(&meals);
                }
                _ => {
                    let secs = rng.next(2 * DAY);
                    w.env.ledger().with_mut(|l| l.timestamp += secs);
                }
            }
            assert_invariant(&w);
            assert!(w.wall.config().redeemed_today <= 20);
        }
    }
}
