//! A vendor's pay-it-forward wall.
//!
//! The wall holds donor money for prepaid meals. Each funded meal is a slot on
//! a 64-slot poster, printed as a tear-off tab. A tab carries no secret: only
//! the vendor, or a scanner the vendor paired, can redeem it, each slot pays
//! once (one bit in the poster's `redeemed` bitmap), never past the daily cap,
//! and the meal price always goes to the vendor.
//!
//! Money only leaves the wall as meals. Unredeemed slots past the expiry period
//! move into a community pot that the vendor can only reissue as new tabs.
//!
//! Invariant: the wall's token balance equals the price of every funded slot
//! that is neither redeemed nor moved, plus the pot.
//!
//! Slots are 0–63 here and 1–64 on paper.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env, String, Vec,
};

pub const SLOTS_PER_POSTER: u32 = 64;
pub const MAX_MEALS_PER_FUNDING: u32 = 10;
pub const MAX_NAME_BYTES: u32 = 24;
pub const MAX_NOTE_BYTES: u32 = 80;
pub const MAX_WALL_NAME_BYTES: u32 = 32;
pub const MAX_DAILY_CAP: u32 = 200;
const SECONDS_PER_DAY: u64 = 86_400;

/// The code version, read by `version()`. The factory can move every wall to
/// new code in one transaction; this number shows which code a wall runs.
#[cfg(not(feature = "fleet-v2"))]
pub const VERSION: u32 = 1;
#[cfg(feature = "fleet-v2")]
pub const VERSION: u32 = 2;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum WallError {
    /// The signer is neither the vendor nor a paired scanner.
    NotAuthorized = 1,
    /// The poster doesn't exist on this wall.
    BadPoster = 2,
    /// The slot has not been funded yet.
    NotFunded = 3,
    /// The slot was already redeemed.
    AlreadyRedeemed = 4,
    /// The slot expired and its value moved to the community pot.
    Expired = 5,
    /// Today's redemptions reached the daily cap.
    DailyCapReached = 6,
    /// Meals must be 1–10 per funding (1–64 per community issue).
    BadAmount = 7,
    /// Name over 24 bytes or note over 80 bytes.
    TextTooLong = 8,
    /// No slot on the poster has expired.
    NothingToRoll = 9,
    /// The pot doesn't cover that many meals.
    PotTooSmall = 10,
    /// Price must be above 0, cap 1–200, name 1–32 bytes, expiry above 0.
    BadConfig = 11,
    /// The donor's balance doesn't cover the meals.
    TooFewFunds = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WallConfig {
    pub vendor: Address,
    pub token: Address,
    pub name: String,
    pub meal_price: i128,
    pub daily_cap: u32,
    pub expiry_secs: u64,
    /// Posters 1..=poster_count exist; the last one takes new fundings.
    pub poster_count: u32,
    pub funding_count: u32,
    /// Day number (UTC days since 1970) that `redeemed_today` counts.
    pub day: u32,
    pub redeemed_today: u32,
    pub pot: i128,
    pub scanners: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Slot {
    pub funding: u32,
    pub funded_at: u64,
    /// Day number of the redemption; meaningful only when the slot's bit is set.
    pub redeemed_day: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Poster {
    pub id: u32,
    pub price: i128,
    pub filled: u32,
    pub redeemed: u64,
    pub moved: u64,
    pub slots: Vec<Slot>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Funding {
    pub id: u32,
    pub donor: Address,
    pub poster: u32,
    pub first_slot: u32,
    pub count: u32,
    pub name: String,
    pub note: String,
    pub at: u64,
    /// True for tabs reissued from the community pot.
    pub community: bool,
}

/// A poster with the funding records its slots point at, in one read.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PosterView {
    pub poster: Poster,
    pub fundings: Vec<Funding>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    Poster(u32),
    Funding(u32),
}

#[contractevent]
pub struct Funded {
    #[topic]
    pub funding: u32,
    pub donor: Address,
    pub poster: u32,
    pub first_slot: u32,
    pub count: u32,
    pub community: bool,
}

#[contractevent]
pub struct Redeemed {
    #[topic]
    pub poster: u32,
    #[topic]
    pub slot: u32,
    pub funding: u32,
    pub day: u32,
    pub by: Address,
}

#[contractevent]
pub struct Rolled {
    #[topic]
    pub poster: u32,
    pub count: u32,
    pub amount: i128,
}

#[contractevent]
pub struct CommunityIssued {
    pub funding: u32,
    pub meals: u32,
    pub amount: i128,
}

#[contractevent]
pub struct ScannerChanged {
    #[topic]
    pub scanner: Address,
    pub added: bool,
}

#[contract]
pub struct Wall;

fn today(env: &Env) -> u32 {
    (env.ledger().timestamp() / SECONDS_PER_DAY) as u32
}

fn bit(map: u64, slot: u32) -> bool {
    map & (1u64 << slot) != 0
}

fn fail(env: &Env, e: WallError) -> ! {
    panic_with_error!(env, e)
}

/// TTL policy: extend an entry to the network's maximum once it falls below
/// half of it.
fn ttl_window(env: &Env) -> (u32, u32) {
    let max = env.storage().max_ttl();
    (max / 2, max)
}

/// Keeps the wall's instance, its code and the factory's executable reference
/// alive.
fn bump_contract(env: &Env) {
    let (threshold, max) = ttl_window(env);
    env.deployer()
        .extend_ttl(env.current_contract_address(), threshold, max);
}

fn bump_entry(env: &Env, key: &DataKey) {
    let (threshold, max) = ttl_window(env);
    env.storage().persistent().extend_ttl(key, threshold, max);
}

fn load_config(env: &Env) -> WallConfig {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn save_config(env: &Env, cfg: &WallConfig) {
    env.storage().instance().set(&DataKey::Config, cfg);
}

fn load_poster(env: &Env, id: u32) -> Poster {
    env.storage()
        .persistent()
        .get(&DataKey::Poster(id))
        .unwrap_or_else(|| fail(env, WallError::BadPoster))
}

fn save_poster(env: &Env, p: &Poster) {
    env.storage().persistent().set(&DataKey::Poster(p.id), p);
}

fn new_poster(env: &Env, id: u32, price: i128) -> Poster {
    Poster {
        id,
        price,
        filled: 0,
        redeemed: 0,
        moved: 0,
        slots: Vec::new(env),
    }
}

fn validate_config(name: &String, meal_price: i128, daily_cap: u32, expiry_secs: u64) -> bool {
    meal_price > 0
        && daily_cap >= 1
        && daily_cap <= MAX_DAILY_CAP
        && name.len() >= 1
        && name.len() <= MAX_WALL_NAME_BYTES
        && expiry_secs > 0
}

/// Gives `meals` consecutive slots to a new funding, starting a new poster
/// whenever the open one is full. Returns the funding and the keys it wrote.
fn allocate(
    env: &Env,
    cfg: &mut WallConfig,
    donor: Address,
    meals: u32,
    name: String,
    note: String,
    community: bool,
) -> Funding {
    cfg.funding_count += 1;
    let id = cfg.funding_count;
    let now = env.ledger().timestamp();
    let mut poster = load_poster(env, cfg.poster_count);
    let mut first: Option<(u32, u32)> = None;
    for _ in 0..meals {
        if poster.filled == SLOTS_PER_POSTER {
            save_poster(env, &poster);
            bump_entry(env, &DataKey::Poster(poster.id));
            cfg.poster_count += 1;
            poster = new_poster(env, cfg.poster_count, cfg.meal_price);
        }
        if first.is_none() {
            first = Some((poster.id, poster.filled));
        }
        poster.slots.push_back(Slot {
            funding: id,
            funded_at: now,
            redeemed_day: 0,
        });
        poster.filled += 1;
    }
    save_poster(env, &poster);
    bump_entry(env, &DataKey::Poster(poster.id));
    let (first_poster, first_slot) = first.unwrap();
    let funding = Funding {
        id,
        donor,
        poster: first_poster,
        first_slot,
        count: meals,
        name,
        note,
        at: now,
        community,
    };
    env.storage()
        .persistent()
        .set(&DataKey::Funding(id), &funding);
    bump_entry(env, &DataKey::Funding(id));
    Funded {
        funding: id,
        donor: funding.donor.clone(),
        poster: first_poster,
        first_slot,
        count: meals,
        community,
    }
    .publish(env);
    funding
}

#[contractimpl]
impl Wall {
    pub fn __constructor(
        env: Env,
        vendor: Address,
        token: Address,
        name: String,
        meal_price: i128,
        daily_cap: u32,
        expiry_secs: u64,
    ) {
        if !validate_config(&name, meal_price, daily_cap, expiry_secs) {
            fail(&env, WallError::BadConfig);
        }
        let cfg = WallConfig {
            vendor,
            token,
            name,
            meal_price,
            daily_cap,
            expiry_secs,
            poster_count: 1,
            funding_count: 0,
            day: today(&env),
            redeemed_today: 0,
            pot: 0,
            scanners: Vec::new(&env),
        };
        save_poster(&env, &new_poster(&env, 1, meal_price));
        save_config(&env, &cfg);
        bump_contract(&env);
        bump_entry(&env, &DataKey::Poster(1));
    }

    /// F2: a donor pays for 1–10 meals; they take the next free slots,
    /// spilling onto a new poster at 64. Returns the funding id.
    pub fn fund(env: Env, donor: Address, meals: u32, name: String, note: String) -> u32 {
        donor.require_auth();
        if meals == 0 || meals > MAX_MEALS_PER_FUNDING {
            fail(&env, WallError::BadAmount);
        }
        if name.len() > MAX_NAME_BYTES || note.len() > MAX_NOTE_BYTES {
            fail(&env, WallError::TextTooLong);
        }
        let mut cfg = load_config(&env);
        let amount = cfg.meal_price * meals as i128;
        let token = token::Client::new(&env, &cfg.token);
        if token.balance(&donor) < amount {
            fail(&env, WallError::TooFewFunds);
        }
        token.transfer(&donor, &env.current_contract_address(), &amount);
        let funding = allocate(&env, &mut cfg, donor, meals, name, note, false);
        save_config(&env, &cfg);
        bump_contract(&env);
        funding.id
    }

    /// F4 and F6: the vendor or a paired scanner spends one funded slot, once,
    /// under the daily cap. The meal price always goes to the vendor.
    pub fn redeem(env: Env, by: Address, poster: u32, slot: u32) {
        by.require_auth();
        let mut cfg = load_config(&env);
        if by != cfg.vendor && !cfg.scanners.contains(&by) {
            fail(&env, WallError::NotAuthorized);
        }
        let mut p = load_poster(&env, poster);
        if slot >= p.filled {
            fail(&env, WallError::NotFunded);
        }
        if bit(p.redeemed, slot) {
            fail(&env, WallError::AlreadyRedeemed);
        }
        if bit(p.moved, slot) {
            fail(&env, WallError::Expired);
        }
        let day = today(&env);
        if cfg.day != day {
            cfg.day = day;
            cfg.redeemed_today = 0;
        }
        if cfg.redeemed_today >= cfg.daily_cap {
            fail(&env, WallError::DailyCapReached);
        }
        p.redeemed |= 1u64 << slot;
        let mut s = p.slots.get(slot).unwrap();
        s.redeemed_day = day;
        p.slots.set(slot, s.clone());
        cfg.redeemed_today += 1;
        save_poster(&env, &p);
        save_config(&env, &cfg);
        token::Client::new(&env, &cfg.token).transfer(
            &env.current_contract_address(),
            &cfg.vendor,
            &p.price,
        );
        Redeemed {
            poster,
            slot,
            funding: s.funding,
            day,
            by,
        }
        .publish(&env);
        bump_contract(&env);
        bump_entry(&env, &DataKey::Poster(poster));
        bump_entry(&env, &DataKey::Funding(s.funding));
    }

    /// F10: anyone may move a poster's expired, unspent slots into the
    /// community pot. Returns how many slots moved.
    pub fn roll_expired(env: Env, poster: u32) -> u32 {
        let mut cfg = load_config(&env);
        let mut p = load_poster(&env, poster);
        let now = env.ledger().timestamp();
        let mut n: u32 = 0;
        for i in 0..p.filled {
            if bit(p.redeemed, i) || bit(p.moved, i) {
                continue;
            }
            let s = p.slots.get(i).unwrap();
            if now >= s.funded_at.saturating_add(cfg.expiry_secs) {
                p.moved |= 1u64 << i;
                n += 1;
            }
        }
        if n == 0 {
            fail(&env, WallError::NothingToRoll);
        }
        let amount = p.price * n as i128;
        cfg.pot += amount;
        save_poster(&env, &p);
        save_config(&env, &cfg);
        Rolled {
            poster,
            count: n,
            amount,
        }
        .publish(&env);
        bump_contract(&env);
        bump_entry(&env, &DataKey::Poster(poster));
        n
    }

    /// F10: the vendor reissues pot value as community tabs, never as money.
    /// Returns the funding id of the new tabs.
    pub fn issue_community(env: Env, meals: u32) -> u32 {
        let mut cfg = load_config(&env);
        cfg.vendor.require_auth();
        if meals == 0 || meals > SLOTS_PER_POSTER {
            fail(&env, WallError::BadAmount);
        }
        let amount = cfg.meal_price * meals as i128;
        if cfg.pot < amount {
            fail(&env, WallError::PotTooSmall);
        }
        cfg.pot -= amount;
        let empty = String::from_str(&env, "");
        let funding = allocate(
            &env,
            &mut cfg,
            env.current_contract_address(),
            meals,
            empty.clone(),
            empty,
            true,
        );
        save_config(&env, &cfg);
        CommunityIssued {
            funding: funding.id,
            meals,
            amount,
        }
        .publish(&env);
        bump_contract(&env);
        funding.id
    }

    /// F11: pair a scanner key that may redeem under the cap. It can never
    /// withdraw: payouts always go to the vendor.
    pub fn add_scanner(env: Env, scanner: Address) {
        let mut cfg = load_config(&env);
        cfg.vendor.require_auth();
        if !cfg.scanners.contains(&scanner) {
            cfg.scanners.push_back(scanner.clone());
            save_config(&env, &cfg);
        }
        ScannerChanged {
            scanner,
            added: true,
        }
        .publish(&env);
        bump_contract(&env);
    }

    /// F11: revoke a scanner; its next redemption fails with NotAuthorized.
    pub fn remove_scanner(env: Env, scanner: Address) {
        let mut cfg = load_config(&env);
        cfg.vendor.require_auth();
        if let Some(i) = cfg.scanners.first_index_of(&scanner) {
            cfg.scanners.remove(i);
            save_config(&env, &cfg);
        }
        ScannerChanged {
            scanner,
            added: false,
        }
        .publish(&env);
        bump_contract(&env);
    }

    pub fn config(env: Env) -> WallConfig {
        load_config(&env)
    }

    /// A poster with every funding record its slots point at.
    pub fn poster_view(env: Env, poster: u32) -> PosterView {
        let p = load_poster(&env, poster);
        let mut fundings: Vec<Funding> = Vec::new(&env);
        let mut last: u32 = 0;
        for s in p.slots.iter() {
            if s.funding != last {
                last = s.funding;
                fundings.push_back(
                    env.storage()
                        .persistent()
                        .get(&DataKey::Funding(s.funding))
                        .unwrap(),
                );
            }
        }
        PosterView {
            poster: p,
            fundings,
        }
    }

    pub fn version(_env: Env) -> u32 {
        VERSION
    }
}

#[cfg(test)]
mod test;
