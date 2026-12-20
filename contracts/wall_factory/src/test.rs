extern crate std;

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env, String};

// Built by `npm run contracts:build` before `cargo test`.
mod wall_v1 {
    soroban_sdk::contractimport!(file = "../target/wasm32v1-none/release/wall.wasm");
}
mod wall_v2 {
    soroban_sdk::contractimport!(file = "../target/fleet-v2/wasm32v1-none/release/wall.wasm");
}

const PRICE: i128 = 5 * 10_000_000;

fn setup() -> (Env, WallFactoryClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let hash = env.deployer().upload_contract_wasm(wall_v1::WASM);
    let admin = Address::generate(&env);
    let id = env.register(WallFactory, (admin.clone(), hash));
    (env.clone(), WallFactoryClient::new(&env, &id), admin)
}

fn create(env: &Env, f: &WallFactoryClient, name: &str) -> (Address, Address) {
    let vendor = Address::generate(env);
    let token = Address::generate(env);
    let wall = f.create_wall(
        &vendor,
        &token,
        &String::from_str(env, name),
        &PRICE,
        &20,
        &300,
    );
    // The vendor, and only the vendor, authorized the deployment.
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, vendor);
    (wall, vendor)
}

#[test]
fn f1_1_create_wall_deploys_a_configured_wall_and_lists_it() {
    let (env, f, _) = setup();
    let (wall, vendor) = create(&env, &f, "Corner Stall");
    let w = wall_v1::Client::new(&env, &wall);
    let cfg = w.config();
    assert_eq!(cfg.vendor, vendor);
    assert_eq!(cfg.name, String::from_str(&env, "Corner Stall"));
    assert_eq!(cfg.meal_price, PRICE);
    assert_eq!(cfg.daily_cap, 20);
    assert_eq!(cfg.expiry_secs, 300);
    assert_eq!(w.version(), 1);
    assert_eq!(f.wall_count(), 1);
    let listed = f.walls(&1, &10);
    assert_eq!(listed.len(), 1);
    let e = listed.get(0).unwrap();
    assert_eq!((e.index, e.address, e.vendor), (1, wall, vendor));
}

#[test]
fn f1_2_create_wall_refuses_bad_config() {
    let (env, f, _) = setup();
    let vendor = Address::generate(&env);
    let token = Address::generate(&env);
    let name = String::from_str(&env, "Corner Stall");
    let long = String::from_str(&env, "A wall name that is far too long!");
    let empty = String::from_str(&env, "");
    let cases = [
        (name.clone(), 0i128, 20u32, 300u64),
        (name.clone(), PRICE, 0, 300),
        (name.clone(), PRICE, 201, 300),
        (long, PRICE, 20, 300),
        (empty, PRICE, 20, 300),
        (name.clone(), PRICE, 20, 0),
    ];
    for (n, price, cap, expiry) in cases {
        assert_eq!(
            f.try_create_wall(&vendor, &token, &n, &price, &cap, &expiry),
            Err(Ok(FactoryError::BadConfig.into()))
        );
    }
    assert_eq!(f.wall_count(), 0);
}

#[test]
fn walls_pages_through_the_registry() {
    let (env, f, _) = setup();
    for i in 0..5 {
        create(&env, &f, if i % 2 == 0 { "Even" } else { "Odd" });
    }
    assert_eq!(f.walls(&4, &10).len(), 2);
    assert_eq!(f.walls(&1, &2).len(), 2);
    assert_eq!(f.walls(&6, &10).len(), 0);
    assert_eq!(f.walls(&0, &100).len(), 5);
}

#[test]
fn f12_1_one_upgrade_moves_every_wall_to_new_code() {
    let (env, f, _) = setup();
    let (a, _) = create(&env, &f, "Wall A");
    let (b, _) = create(&env, &f, "Wall B");
    assert_eq!(wall_v1::Client::new(&env, &a).version(), 1);
    assert_eq!(wall_v1::Client::new(&env, &b).version(), 1);
    let v2 = env.deployer().upload_contract_wasm(wall_v2::WASM);
    f.upgrade_walls(&v2);
    assert_eq!(f.wall_hash(), v2);
    assert_eq!(wall_v1::Client::new(&env, &a).version(), 2);
    assert_eq!(wall_v1::Client::new(&env, &b).version(), 2);
    // Storage survives the upgrade.
    assert_eq!(
        wall_v1::Client::new(&env, &a).config().name,
        String::from_str(&env, "Wall A")
    );
}

#[test]
fn f12_1_an_upgraded_wall_keeps_its_money_and_slots() {
    let (env, f, _) = setup();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = soroban_sdk::token::TokenClient::new(&env, &sac.address());
    let vendor = Address::generate(&env);
    let donor = Address::generate(&env);
    soroban_sdk::token::StellarAssetClient::new(&env, &sac.address()).mint(&donor, &(10 * PRICE));
    let address = f.create_wall(&vendor, &sac.address(), &String::from_str(&env, "Funded"), &PRICE, &20, &300);
    let wall = wall_v1::Client::new(&env, &address);
    let empty = String::from_str(&env, "");
    wall.fund(&donor, &3, &String::from_str(&env, "Ana"), &empty);
    wall.redeem(&vendor, &1, &0);

    f.upgrade_walls(&env.deployer().upload_contract_wasm(wall_v2::WASM));

    // Same address, same money, same slots, now running version 2.
    assert_eq!(wall.version(), 2);
    assert_eq!(token.balance(&address), 2 * PRICE);
    let p = wall.poster_view(&1).poster;
    assert_eq!((p.filled, p.redeemed), (3, 0b001));
    // The new code still pays out a waiting slot, and still refuses a spent one.
    wall.redeem(&vendor, &1, &1);
    assert_eq!(token.balance(&vendor), 2 * PRICE);
    assert_eq!(token.balance(&address), PRICE);
    assert!(wall.try_redeem(&vendor, &1, &0).is_err());
}

#[test]
fn only_the_admin_upgrades() {
    let (env, f, admin) = setup();
    let v2 = env.deployer().upload_contract_wasm(wall_v2::WASM);
    f.upgrade_walls(&v2);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, admin);
    // Without the admin's signature the upgrade is refused.
    env.set_auths(&[]);
    assert!(f.try_upgrade_walls(&v2).is_err());
}
