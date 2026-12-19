#![no_std]
//! Strongroom vault.
//!
//! A Soroban custom account that releases funds only when an authorization is
//! signed by two keys at once: a classical Ed25519 key and a post-quantum
//! ML-DSA-65 key (verified on chain through CAP-87). Stealing one key is not
//! enough to move anything.
//!
//! Deposits need no code here. Each customer is given a CAP-84 muxed address
//! (this contract's id plus a 64-bit customer id); the asset contract credits
//! the vault and tags the transfer event with `to_muxed_id`, which is what an
//! indexer uses to keep per-customer balances.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

/// ML-DSA-65 public key length in bytes (FIPS 204).
pub const PQ_PK_LEN: u32 = 1952;
/// ML-DSA-65 signature length in bytes (FIPS 204).
pub const PQ_SIG_LEN: u32 = 3309;

// Keep the instance alive for ~30 days on every use (5 s ledgers).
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
pub enum VaultError {
    NotInitialized = 1,
}

/// Emitted when the vault moves to a new key pair.
#[contractevent(topics = ["rotated"])]
#[derive(Clone, Debug, PartialEq)]
pub struct Rotated {
    pub ed: BytesN<32>,
    pub pq_hash: BytesN<32>,
}

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    pub fn __constructor(env: Env, ed: BytesN<32>, pq: BytesN<1952>) {
        set_signers(&env, &Signers { ed, pq });
    }

    /// The public keys currently guarding the vault.
    pub fn signers(env: Env) -> Result<Signers, VaultError> {
        get_signers(&env)
    }

    /// Replace both keys. The vault authorizes this itself, so the call has to
    /// carry a hybrid signature from the *current* pair.
    pub fn rotate(env: Env, ed: BytesN<32>, pq: BytesN<1952>) {
        env.current_contract_address().require_auth();
        let pq_hash = env.crypto().sha256(&pq.clone().into()).to_bytes();
        set_signers(&env, &Signers { ed: ed.clone(), pq });
        Rotated { ed, pq_hash }.publish(&env);
    }
}

#[contractimpl]
impl CustomAccountInterface for Vault {
    type Signature = HybridSig;
    type Error = VaultError;

    /// Both checks trap on a bad signature, so reaching `Ok` means the payload
    /// was signed by the Ed25519 key *and* the ML-DSA-65 key.
    fn __check_auth(
        env: Env,
        payload: Hash<32>,
        sig: HybridSig,
        _contexts: Vec<Context>,
    ) -> Result<(), VaultError> {
        let signers = get_signers(&env)?;
        let msg: Bytes = payload.to_bytes().into();
        env.crypto().ed25519_verify(&signers.ed, &msg, &sig.ed);
        env.crypto()
            .ml_dsa_65_verify(&signers.pq, &msg, &sig.pq, &Bytes::new(&env));
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }
}

fn set_signers(env: &Env, signers: &Signers) {
    env.storage().instance().set(&DataKey::Signers, signers);
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn get_signers(env: &Env) -> Result<Signers, VaultError> {
    env.storage()
        .instance()
        .get(&DataKey::Signers)
        .ok_or(VaultError::NotInitialized)
}

#[cfg(test)]
mod test;
