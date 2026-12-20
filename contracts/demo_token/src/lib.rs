//! Demo dollars: a minimal SEP-41 token with an open, capped faucet.
//!
//! It exists so anyone can get test money in one transaction, with no trustline
//! and no outside faucet. It has no value. Walls only use the standard token
//! interface, so the same wall code also runs against a Stellar Asset Contract
//! such as testnet USDC.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenInterface, Address, Env, MuxedAddress, String,
};

/// 7 decimals, like USDC on Stellar.
pub const DECIMALS: u32 = 7;
/// One faucet call mints 100 demo dollars.
pub const FAUCET_AMOUNT: i128 = 100 * 10_000_000;
/// The faucet refuses accounts already holding 1,000 demo dollars or more.
pub const FAUCET_LIMIT: i128 = 1_000 * 10_000_000;

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TokenError {
    FaucetLimit = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    NegativeAmount = 4,
    BadExpiration = 5,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Balance(Address),
    Allowance(Address, Address),
}

#[contracttype]
#[derive(Clone)]
struct AllowanceValue {
    amount: i128,
    live_until_ledger: u32,
}

#[contractevent(data_format = "single-value")]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent(data_format = "single-value")]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent(data_format = "single-value")]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contractevent(data_format = "vec")]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contract]
pub struct DemoToken;

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, max);
}

fn read_balance(env: &Env, id: &Address) -> i128 {
    env.storage()
        .persistent()
        .get::<_, i128>(&DataKey::Balance(id.clone()))
        .unwrap_or(0)
}

fn write_balance(env: &Env, id: &Address, amount: i128) {
    let key = DataKey::Balance(id.clone());
    env.storage().persistent().set(&key, &amount);
    let max = env.storage().max_ttl();
    env.storage().persistent().extend_ttl(&key, BUMP_THRESHOLD, max);
}

fn check_nonnegative(env: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(env, TokenError::NegativeAmount);
    }
}

fn spend_balance(env: &Env, id: &Address, amount: i128) {
    let balance = read_balance(env, id);
    if balance < amount {
        panic_with_error!(env, TokenError::InsufficientBalance);
    }
    write_balance(env, id, balance - amount);
}

fn receive_balance(env: &Env, id: &Address, amount: i128) {
    let balance = read_balance(env, id);
    write_balance(env, id, balance + amount);
}

fn read_allowance(env: &Env, from: &Address, spender: &Address) -> AllowanceValue {
    let key = DataKey::Allowance(from.clone(), spender.clone());
    match env.storage().temporary().get::<_, AllowanceValue>(&key) {
        Some(a) if a.live_until_ledger >= env.ledger().sequence() => a,
        _ => AllowanceValue {
            amount: 0,
            live_until_ledger: 0,
        },
    }
}

fn write_allowance(env: &Env, from: &Address, spender: &Address, amount: i128, live_until_ledger: u32) {
    if amount > 0 && live_until_ledger < env.ledger().sequence() {
        panic_with_error!(env, TokenError::BadExpiration);
    }
    let key = DataKey::Allowance(from.clone(), spender.clone());
    env.storage().temporary().set(
        &key,
        &AllowanceValue {
            amount,
            live_until_ledger,
        },
    );
    if amount > 0 {
        let live_for = live_until_ledger - env.ledger().sequence();
        env.storage().temporary().extend_ttl(&key, live_for, live_for);
    }
}

fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
    let allowance = read_allowance(env, from, spender);
    if allowance.amount < amount {
        panic_with_error!(env, TokenError::InsufficientAllowance);
    }
    if amount > 0 {
        write_allowance(
            env,
            from,
            spender,
            allowance.amount - amount,
            allowance.live_until_ledger,
        );
    }
}

#[contractimpl]
impl DemoToken {
    /// Mints 100 demo dollars to `to`. Anyone may call it, for any address,
    /// as long as that address holds under 1,000 demo dollars.
    pub fn faucet(env: Env, to: Address) {
        bump_instance(&env);
        let balance = read_balance(&env, &to);
        if balance >= FAUCET_LIMIT {
            panic_with_error!(&env, TokenError::FaucetLimit);
        }
        write_balance(&env, &to, balance + FAUCET_AMOUNT);
        Mint {
            to,
            amount: FAUCET_AMOUNT,
        }
        .publish(&env);
    }
}

#[contractimpl]
impl TokenInterface for DemoToken {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        read_allowance(&env, &from, &spender).amount
    }

    fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        check_nonnegative(&env, amount);
        bump_instance(&env);
        write_allowance(&env, &from, &spender, amount, live_until_ledger);
        Approve {
            from,
            spender,
            amount,
            live_until_ledger,
        }
        .publish(&env);
    }

    fn balance(env: Env, id: Address) -> i128 {
        read_balance(&env, &id)
    }

    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        check_nonnegative(&env, amount);
        bump_instance(&env);
        let to = to.address();
        spend_balance(&env, &from, amount);
        receive_balance(&env, &to, amount);
        Transfer { from, to, amount }.publish(&env);
    }

    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        check_nonnegative(&env, amount);
        bump_instance(&env);
        spend_allowance(&env, &from, &spender, amount);
        spend_balance(&env, &from, amount);
        receive_balance(&env, &to, amount);
        Transfer { from, to, amount }.publish(&env);
    }

    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        check_nonnegative(&env, amount);
        bump_instance(&env);
        spend_balance(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        check_nonnegative(&env, amount);
        bump_instance(&env);
        spend_allowance(&env, &from, &spender, amount);
        spend_balance(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    fn name(env: Env) -> String {
        String::from_str(&env, "Tuppence demo dollars (testnet, no value)")
    }

    fn symbol(env: Env) -> String {
        String::from_str(&env, "DEMO")
    }
}

#[cfg(test)]
mod test;
