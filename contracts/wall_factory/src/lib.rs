//! Deploys and lists walls, one per vendor, all running shared code.
//!
//! The factory owns an executable reference entry tagged "wall" that holds a
//! Wasm hash. Every wall it deploys uses that entry as its executable (CAP-85),
//! so one `upgrade_walls` transaction moves the whole fleet to new code, and
//! each wall still keeps its own address, balance and storage.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    BytesN, ContractExecutable, ContractExecutableRef, Env, String, Vec,
};

/// The tag of the executable reference entry every wall runs.
pub const WALL_TAG: &str = "wall";
/// The most entries `walls` returns per call.
pub const MAX_PAGE: u32 = 50;

const MAX_WALL_NAME_BYTES: u32 = 32;
const MAX_DAILY_CAP: u32 = 200;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    /// Price must be above 0, cap 1–200, name 1–32 bytes, expiry above 0.
    BadConfig = 1,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WallEntry {
    pub index: u32,
    pub address: Address,
    pub vendor: Address,
    pub name: String,
    pub created: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Count,
    Wall(u32),
}

#[contractevent]
pub struct WallCreated {
    #[topic]
    pub index: u32,
    pub address: Address,
    pub vendor: Address,
    pub name: String,
}

#[contractevent]
pub struct FleetUpgraded {
    pub old_hash: BytesN<32>,
    pub new_hash: BytesN<32>,
}

#[contract]
pub struct WallFactory;

fn tag(env: &Env) -> String {
    String::from_str(env, WALL_TAG)
}

/// Extends the factory, its code and the "wall" reference entry once they fall
/// below half the network's maximum TTL.
fn bump(env: &Env) {
    let max = env.storage().max_ttl();
    let threshold = max / 2;
    env.deployer()
        .extend_ttl(env.current_contract_address(), threshold, max);
    env.executable_refs().extend_ttl(&tag(env), threshold, max);
}

fn count(env: &Env) -> u32 {
    env.storage().instance().get(&DataKey::Count).unwrap_or(0)
}

#[contractimpl]
impl WallFactory {
    /// `wall_wasm_hash` must already be uploaded.
    pub fn __constructor(env: Env, admin: Address, wall_wasm_hash: BytesN<32>) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Count, &0u32);
        env.executable_refs().set(&tag(&env), &wall_wasm_hash);
        bump(&env);
    }

    /// F1: deploys the vendor's own wall from the shared "wall" reference and
    /// lists it. Returns the wall's address.
    pub fn create_wall(
        env: Env,
        vendor: Address,
        token: Address,
        name: String,
        meal_price: i128,
        daily_cap: u32,
        expiry_secs: u64,
    ) -> Address {
        vendor.require_auth();
        let valid = meal_price > 0
            && daily_cap >= 1
            && daily_cap <= MAX_DAILY_CAP
            && name.len() >= 1
            && name.len() <= MAX_WALL_NAME_BYTES
            && expiry_secs > 0;
        if !valid {
            panic_with_error!(&env, FactoryError::BadConfig);
        }
        let index = count(&env) + 1;
        let mut salt = [0u8; 32];
        salt[28..].copy_from_slice(&index.to_be_bytes());
        let address = env.deployer().with_current_contract(salt).deploy_contract(
            ContractExecutable::ExternalRef(ContractExecutableRef {
                owner: env.current_contract_address(),
                tag: tag(&env),
            }),
            (
                vendor.clone(),
                token,
                name.clone(),
                meal_price,
                daily_cap,
                expiry_secs,
            ),
        );
        let entry = WallEntry {
            index,
            address: address.clone(),
            vendor: vendor.clone(),
            name: name.clone(),
            created: env.ledger().timestamp(),
        };
        let key = DataKey::Wall(index);
        env.storage().persistent().set(&key, &entry);
        let max = env.storage().max_ttl();
        env.storage().persistent().extend_ttl(&key, max / 2, max);
        env.storage().instance().set(&DataKey::Count, &index);
        WallCreated {
            index,
            address: address.clone(),
            vendor,
            name,
        }
        .publish(&env);
        bump(&env);
        address
    }

    /// Walls `start`, `start + 1`, … (1-based), at most `limit` and 50.
    pub fn walls(env: Env, start: u32, limit: u32) -> Vec<WallEntry> {
        let total = count(&env);
        let mut out = Vec::new(&env);
        let first = start.max(1);
        let last = first
            .saturating_add(limit.min(MAX_PAGE))
            .saturating_sub(1)
            .min(total);
        let mut i = first;
        while i <= last {
            if let Some(e) = env.storage().persistent().get(&DataKey::Wall(i)) {
                out.push_back(e);
            }
            i += 1;
        }
        out
    }

    pub fn wall_count(env: Env) -> u32 {
        count(&env)
    }

    /// The Wasm hash every wall currently runs.
    pub fn wall_hash(env: Env) -> BytesN<32> {
        env.executable_refs().get(&tag(&env)).unwrap()
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    /// F12: points the "wall" reference at new code, so every wall runs it
    /// from its next call. `new_wasm_hash` must already be uploaded.
    pub fn upgrade_walls(env: Env, new_wasm_hash: BytesN<32>) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        let old_hash = env.executable_refs().get(&tag(&env)).unwrap();
        env.executable_refs().set(&tag(&env), &new_wasm_hash);
        FleetUpgraded {
            old_hash,
            new_hash: new_wasm_hash,
        }
        .publish(&env);
        bump(&env);
    }
}

#[cfg(test)]
mod test;
