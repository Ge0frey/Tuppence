extern crate std;

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env};

fn setup() -> (Env, DemoTokenClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(DemoToken, ());
    let client = DemoTokenClient::new(&env, &id);
    (env, client)
}

#[test]
fn faucet_mints_100_with_no_auth_needed() {
    let env = Env::default();
    let id = env.register(DemoToken, ());
    let client = DemoTokenClient::new(&env, &id);
    let donor = Address::generate(&env);
    client.faucet(&donor);
    assert_eq!(client.balance(&donor), FAUCET_AMOUNT);
    assert!(env.auths().is_empty());
}

#[test]
fn faucet_refuses_at_1000() {
    let (env, client) = setup();
    let donor = Address::generate(&env);
    for _ in 0..10 {
        client.faucet(&donor);
    }
    assert_eq!(client.balance(&donor), FAUCET_LIMIT);
    assert_eq!(client.try_faucet(&donor), Err(Ok(TokenError::FaucetLimit.into())));
}

#[test]
fn transfer_moves_balance_and_refuses_overdraft() {
    let (env, client) = setup();
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    client.faucet(&a);
    client.transfer(&a, &b, &(15 * 10_000_000));
    assert_eq!(client.balance(&a), 85 * 10_000_000);
    assert_eq!(client.balance(&b), 15 * 10_000_000);
    assert_eq!(
        client.try_transfer(&b, &a, &(16 * 10_000_000)),
        Err(Ok(TokenError::InsufficientBalance.into()))
    );
}

#[test]
fn allowance_flow() {
    let (env, client) = setup();
    let a = Address::generate(&env);
    let s = Address::generate(&env);
    let b = Address::generate(&env);
    client.faucet(&a);
    client.approve(&a, &s, &500, &(env.ledger().sequence() + 100));
    assert_eq!(client.allowance(&a, &s), 500);
    client.transfer_from(&s, &a, &b, &200);
    assert_eq!(client.allowance(&a, &s), 300);
    assert_eq!(client.balance(&b), 200);
    assert_eq!(
        client.try_transfer_from(&s, &a, &b, &301),
        Err(Ok(TokenError::InsufficientAllowance.into()))
    );
}

#[test]
fn metadata() {
    let (_env, client) = setup();
    assert_eq!(client.decimals(), 7);
    assert_eq!(client.symbol(), String::from_str(&_env, "DEMO"));
}
