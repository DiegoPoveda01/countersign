#![no_std]
//! An account for a Countersign vault's guardian or recovery address.
//!
//! It approves a call only when both an Ed25519 and an ML-DSA-65 key sign it.
//! A vault whose guardian and recovery are plain Stellar accounts is only as
//! quantum-safe as Ed25519: whoever breaks both can install their own keys.
//!
//! The keys are fixed at deployment and the account holds no funds. A vault
//! replaces a lost guardian with `replace_guardian`.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

const TTL_THRESHOLD: u32 = 17_280 * 7;
const TTL_EXTEND_TO: u32 = 17_280 * 30;

/// The two public keys that must both sign.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Signers {
    pub ed: BytesN<32>,
    pub pq: BytesN<1952>,
}

/// What a caller puts in the authorization entry's signature field.
#[contracttype]
#[derive(Clone, Debug)]
pub struct HybridSig {
    pub ed: BytesN<64>,
    pub pq: BytesN<3309>,
}

#[contracttype]
enum DataKey {
    Signers,
}

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum RoleError {
    NotInitialized = 1,
}

#[contract]
pub struct Role;

#[contractimpl]
impl Role {
    pub fn __constructor(env: Env, signers: Signers) {
        env.storage().instance().set(&DataKey::Signers, &signers);
        extend(&env);
    }

    pub fn signers(env: Env) -> Result<Signers, RoleError> {
        env.storage()
            .instance()
            .get(&DataKey::Signers)
            .ok_or(RoleError::NotInitialized)
    }
}

#[contractimpl]
impl CustomAccountInterface for Role {
    type Signature = HybridSig;
    type Error = RoleError;

    /// Both checks trap on a bad signature.
    fn __check_auth(
        env: Env,
        payload: Hash<32>,
        sig: HybridSig,
        _contexts: Vec<Context>,
    ) -> Result<(), RoleError> {
        let signers = Self::signers(env.clone())?;
        let msg: Bytes = payload.to_bytes().into();
        env.crypto().ed25519_verify(&signers.ed, &msg, &sig.ed);
        env.crypto()
            .ml_dsa_65_verify(&signers.pq, &msg, &sig.pq, &Bytes::new(&env));
        extend(&env);
        Ok(())
    }
}

fn extend(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
