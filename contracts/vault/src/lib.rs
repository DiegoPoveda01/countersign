#![no_std]
//! Countersign vault.
//!
//! A Soroban custom account for a custodian's omnibus wallet.
//!
//! - **Two keys, both required.** `__check_auth` accepts an authorization only
//!   when it is signed by a classical Ed25519 key and a post-quantum ML-DSA-65
//!   key (verified on chain through CAP-87). Stealing one key moves nothing.
//! - **Policy, enforced on chain.** Even with both keys, funds leave only by
//!   `transfer`, only to approved destinations and only up to a daily limit
//!   per asset. Loosening the policy (a new destination, a higher limit) waits
//!   `delay` seconds; tightening it is immediate.
//! - **A guardian** (for example the security team's account) can freeze the
//!   vault and veto pending changes, recoveries included. It can never move
//!   funds.
//!   If its key turns hostile, the current keys and the recovery address
//!   together replace it. In the same way, the current keys and the guardian
//!   together replace a hostile recovery address.
//! - **Recovery.** If a key is lost, the recovery address can propose a new
//!   key pair, which is installed only after `delay`. The current keys can
//!   cancel the proposal while it waits, unless the vault is frozen.
//! - **If both keys are stolen**, the guardian freezes the vault. While it is
//!   frozen the keys cannot rotate themselves or cancel a recovery, and
//!   unfreezing waits `delay` (a new freeze cancels it) and is refused while a
//!   recovery is pending, so the recovery address can take the vault back.
//! - **No Ed25519-only role.** The guardian and the recovery address can be any
//!   account; deploy them as `countersign-role` contracts so that breaking
//!   Ed25519 gives an attacker neither.
//!
//! Deposits need no code here. Each customer is given a CAP-84 muxed address
//! (this contract's id plus a 64-bit customer id); the asset contract credits
//! the vault and tags the transfer event with `to_muxed_id`, which is what an
//! indexer uses to keep per-customer balances.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    symbol_short, Address, Bytes, BytesN, Env, IntoVal, Map, MuxedAddress, TryFromVal, Val, Vec,
};

/// ML-DSA-65 public key length in bytes (FIPS 204).
pub const PQ_PK_LEN: u32 = 1952;
/// ML-DSA-65 signature length in bytes (FIPS 204).
pub const PQ_SIG_LEN: u32 = 3309;

const DAY: u64 = 86_400;
/// Longest `delay` a vault can be deployed with. A longer one would leave a
/// recovery out of reach.
pub const MAX_DELAY: u64 = 30 * DAY;
// Keep entries alive for ~30 days on every use (5 s ledgers).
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

/// Roles and timing. The delay is fixed at deployment.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    /// May freeze the vault and veto pending changes. Cannot move funds.
    pub guardian: Address,
    /// May propose a new key pair, installed after `delay`.
    pub recovery: Address,
    /// Seconds a loosening of the policy, or a recovery, waits before it applies.
    pub delay: u64,
}

/// Daily withdrawal limit of one asset. A raise waits in `pending` until `eta`.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Limit {
    pub amount: i128,
    pub pending: i128,
    /// 0 when nothing is pending.
    pub eta: u64,
}

/// What has left the vault on `day` (days since the Unix epoch), per asset.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Spent {
    pub day: u64,
    pub amount: i128,
}

/// A key pair proposed by the recovery address.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Recovery {
    pub signers: Signers,
    pub eta: u64,
}

/// Read-only summary of one asset's policy.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct AssetPolicy {
    pub limit: i128,
    pub spent_today: i128,
    pub pending_limit: i128,
    pub pending_eta: u64,
}

#[contracttype]
enum DataKey {
    Signers,
    Config,
    Frozen,
    Recovery,
    /// When a requested unfreeze applies.
    Unfreeze,
    Limit(Address),
    Spent(Address),
    /// Destination and its muxed id, if any -> time from which it may receive funds.
    Allowed(Address, Option<u64>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum VaultError {
    NotInitialized = 1,
    Frozen = 2,
    DestinationNotAllowed = 3,
    OverDailyLimit = 4,
    /// The signature would authorize something other than a token transfer
    /// or a call to the vault itself (for example an `approve`).
    NotPermitted = 5,
    NoRecovery = 6,
    RecoveryNotReady = 7,
    InvalidAmount = 8,
    /// Unfreezing waits until the pending recovery is installed or vetoed.
    RecoveryPending = 9,
}

#[contractevent(topics = ["rotated"])]
#[derive(Clone, Debug, PartialEq)]
pub struct Rotated {
    pub ed: BytesN<32>,
    pub pq_hash: BytesN<32>,
}

#[contractevent(topics = ["limit"])]
#[derive(Clone, Debug, PartialEq)]
pub struct LimitSet {
    #[topic]
    pub asset: Address,
    pub amount: i128,
    /// When it applies.
    pub eta: u64,
}

#[contractevent(topics = ["allowed"])]
#[derive(Clone, Debug, PartialEq)]
pub struct DestinationAllowed {
    #[topic]
    pub destination: Address,
    /// The approved muxed id; `None` approves only the plain address.
    pub id: Option<u64>,
    pub eta: u64,
}

#[contractevent(topics = ["removed"])]
#[derive(Clone, Debug, PartialEq)]
pub struct DestinationRemoved {
    #[topic]
    pub destination: Address,
    pub id: Option<u64>,
}

#[contractevent(topics = ["vetoed"])]
#[derive(Clone, Debug, PartialEq)]
pub struct Vetoed {
    #[topic]
    pub target: Address,
    pub id: Option<u64>,
}

#[contractevent(topics = ["frozen"])]
#[derive(Clone, Debug, PartialEq)]
pub struct FrozenSet {
    pub frozen: bool,
}

#[contractevent(topics = ["unfreeze"])]
#[derive(Clone, Debug, PartialEq)]
pub struct UnfreezeRequested {
    /// When the vault unfreezes.
    pub eta: u64,
}

#[contractevent(topics = ["recovery"])]
#[derive(Clone, Debug, PartialEq)]
pub struct RecoveryStarted {
    pub ed: BytesN<32>,
    pub pq_hash: BytesN<32>,
    pub eta: u64,
}

#[contractevent(topics = ["recovery_cancelled"])]
#[derive(Clone, Debug, PartialEq)]
pub struct RecoveryCancelled {}

#[contractevent(topics = ["guardian"])]
#[derive(Clone, Debug, PartialEq)]
pub struct GuardianReplaced {
    pub guardian: Address,
}

#[contractevent(topics = ["recovery_replaced"])]
#[derive(Clone, Debug, PartialEq)]
pub struct RecoveryReplaced {
    pub recovery: Address,
}

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// The starting `limits` and `allowed` destinations apply immediately.
    pub fn __constructor(
        env: Env,
        signers: Signers,
        config: Config,
        limits: Map<Address, i128>,
        allowed: Vec<MuxedAddress>,
    ) {
        assert!(
            config.delay > 0 && config.delay <= MAX_DELAY,
            "delay out of range"
        );
        assert!(
            config.guardian != config.recovery,
            "guardian and recovery must differ"
        );
        set_signers(&env, &signers);
        env.storage().instance().set(&DataKey::Config, &config);
        for (asset, amount) in limits.iter() {
            assert!(amount >= 0, "negative limit");
            put(
                &env,
                &DataKey::Limit(asset),
                &Limit {
                    amount,
                    pending: 0,
                    eta: 0,
                },
            );
        }
        for destination in allowed.iter() {
            put(&env, &allowed_key(&destination), &0u64);
        }
    }

    // ---- Reads -------------------------------------------------------------

    /// The public keys currently guarding the vault.
    pub fn signers(env: Env) -> Result<Signers, VaultError> {
        env.storage()
            .instance()
            .get(&DataKey::Signers)
            .ok_or(VaultError::NotInitialized)
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    /// True from a guardian freeze until a requested unfreeze applies.
    pub fn frozen(env: Env) -> bool {
        let store = env.storage().instance();
        store.get(&DataKey::Frozen).unwrap_or(false)
            && store
                .get::<_, u64>(&DataKey::Unfreeze)
                .is_none_or(|eta| env.ledger().timestamp() < eta)
    }

    /// When a requested unfreeze applies, if one is pending.
    pub fn unfreeze_at(env: Env) -> Option<u64> {
        env.storage().instance().get(&DataKey::Unfreeze)
    }

    /// Daily limit, today's spending and any pending raise for an asset.
    pub fn policy(env: Env, asset: Address) -> AssetPolicy {
        let limit = current_limit(&env, &asset);
        let (pending_limit, pending_eta) = limit.as_ref().map_or((0, 0), |l| (l.pending, l.eta));
        AssetPolicy {
            limit: limit.map_or(0, |l| l.amount),
            spent_today: spent_today(&env, &asset),
            pending_limit,
            pending_eta,
        }
    }

    /// When a destination may receive funds; `None` if it is not on the list.
    /// A muxed address and its plain address are different destinations.
    pub fn allowed_from(env: Env, destination: MuxedAddress) -> Option<u64> {
        env.storage().persistent().get(&allowed_key(&destination))
    }

    pub fn recovery(env: Env) -> Option<Recovery> {
        env.storage().instance().get(&DataKey::Recovery)
    }

    // ---- Policy: the vault authorizes these itself, so both keys sign ------

    /// Lowering a limit applies now; raising it applies after `delay`. Refused
    /// while frozen: stolen keys must not queue a raise behind a recovery, nor
    /// zero the limits to keep the vault shut long after it.
    pub fn set_limit(env: Env, asset: Address, amount: i128) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if amount < 0 {
            return Err(VaultError::InvalidAmount);
        }
        if Self::frozen(env.clone()) {
            return Err(VaultError::Frozen);
        }
        let now = env.ledger().timestamp();
        let current = current_limit(&env, &asset).map_or(0, |l| l.amount);
        let (limit, eta) = if amount <= current {
            (
                Limit {
                    amount,
                    pending: 0,
                    eta: 0,
                },
                now,
            )
        } else {
            let eta = now + config(&env).delay;
            (
                Limit {
                    amount: current,
                    pending: amount,
                    eta,
                },
                eta,
            )
        };
        put(&env, &DataKey::Limit(asset.clone()), &limit);
        LimitSet { asset, amount, eta }.publish(&env);
        Ok(())
    }

    /// A new destination can receive funds only after `delay`. Approving a
    /// muxed address approves that id alone, so an account shared by many
    /// customers (an exchange's) does not open the vault to all of them.
    /// Refused while frozen, like a raised limit.
    pub fn allow(env: Env, destination: MuxedAddress) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if Self::frozen(env.clone()) {
            return Err(VaultError::Frozen);
        }
        let key = allowed_key(&destination);
        if env.storage().persistent().has(&key) {
            return Ok(());
        }
        let eta = env.ledger().timestamp() + config(&env).delay;
        put(&env, &key, &eta);
        DestinationAllowed {
            destination: destination.address(),
            id: destination.id(),
            eta,
        }
        .publish(&env);
        Ok(())
    }

    /// Removing a destination applies now. Refused while frozen, when nothing
    /// can leave anyway, so stolen keys cannot empty the list.
    pub fn disallow(env: Env, destination: MuxedAddress) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if Self::frozen(env.clone()) {
            return Err(VaultError::Frozen);
        }
        env.storage()
            .persistent()
            .remove(&allowed_key(&destination));
        DestinationRemoved {
            destination: destination.address(),
            id: destination.id(),
        }
        .publish(&env);
        Ok(())
    }

    /// The vault unfreezes after `delay`, unless the guardian freezes it
    /// again first. Refused while a recovery is pending.
    pub fn unfreeze(env: Env) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        let store = env.storage().instance();
        if !Self::frozen(env.clone()) || store.has(&DataKey::Unfreeze) {
            return Ok(());
        }
        if store.has(&DataKey::Recovery) {
            return Err(VaultError::RecoveryPending);
        }
        let eta = env.ledger().timestamp() + config(&env).delay;
        store.set(&DataKey::Unfreeze, &eta);
        UnfreezeRequested { eta }.publish(&env);
        Ok(())
    }

    /// Replace both keys at once, signed by the current pair. Refused while
    /// frozen, so stolen keys cannot lock the owners out. Drops a recovery that
    /// is still waiting, or anyone could later install it over the new keys.
    pub fn rotate(env: Env, ed: BytesN<32>, pq: BytesN<1952>) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if Self::frozen(env.clone()) {
            return Err(VaultError::Frozen);
        }
        let store = env.storage().instance();
        if store.has(&DataKey::Recovery) {
            store.remove(&DataKey::Recovery);
            RecoveryCancelled {}.publish(&env);
        }
        let pq_hash = sha256(&env, &pq);
        set_signers(&env, &Signers { ed: ed.clone(), pq });
        Rotated { ed, pq_hash }.publish(&env);
        Ok(())
    }

    /// The current keys refuse a recovery they did not ask for. Refused while
    /// frozen: then only the guardian can stop a recovery.
    pub fn cancel_recovery(env: Env) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if Self::frozen(env.clone()) {
            return Err(VaultError::Frozen);
        }
        if !env.storage().instance().has(&DataKey::Recovery) {
            return Err(VaultError::NoRecovery);
        }
        env.storage().instance().remove(&DataKey::Recovery);
        RecoveryCancelled {}.publish(&env);
        Ok(())
    }

    /// Replaces the guardian, signed by the current keys and the recovery
    /// address together. Without it a hostile guardian could freeze the vault
    /// and veto every recovery forever. Applies at once: the guardian it
    /// removes could otherwise block it.
    pub fn replace_guardian(env: Env, guardian: Address) {
        env.current_contract_address().require_auth();
        let mut config = config(&env);
        config.recovery.require_auth();
        assert!(
            guardian != config.recovery,
            "guardian and recovery must differ"
        );
        config.guardian = guardian.clone();
        env.storage().instance().set(&DataKey::Config, &config);
        GuardianReplaced { guardian }.publish(&env);
    }

    /// Replaces the recovery address, signed by the current keys and the
    /// guardian together, and drops the recovery it proposed, if any. Without
    /// it a stolen recovery key could propose again and again, and each
    /// proposal keeps a frozen vault from opening. Applies at once.
    pub fn replace_recovery(env: Env, recovery: Address) {
        env.current_contract_address().require_auth();
        let mut config = config(&env);
        config.guardian.require_auth();
        assert!(
            recovery != config.guardian,
            "guardian and recovery must differ"
        );
        config.recovery = recovery.clone();
        let store = env.storage().instance();
        store.set(&DataKey::Config, &config);
        if store.has(&DataKey::Recovery) {
            store.remove(&DataKey::Recovery);
            RecoveryCancelled {}.publish(&env);
        }
        RecoveryReplaced { recovery }.publish(&env);
    }

    // ---- Guardian ----------------------------------------------------------

    /// Stops every withdrawal until both keys unfreeze the vault. Also
    /// cancels an unfreeze that is still waiting.
    pub fn freeze(env: Env) {
        config(&env).guardian.require_auth();
        env.storage().instance().set(&DataKey::Frozen, &true);
        env.storage().instance().remove(&DataKey::Unfreeze);
        FrozenSet { frozen: true }.publish(&env);
    }

    /// Cancels a pending limit raise for `target` (as an asset), a pending
    /// destination `target` that is not active yet, and, when `target` is the
    /// recovery address, a pending recovery.
    pub fn veto(env: Env, target: MuxedAddress) {
        let (key, id) = (allowed_key(&target), target.id());
        let target = target.address();
        let config = config(&env);
        config.guardian.require_auth();
        if target == config.recovery && env.storage().instance().has(&DataKey::Recovery) {
            env.storage().instance().remove(&DataKey::Recovery);
            RecoveryCancelled {}.publish(&env);
        }
        if let Some(l) = current_limit(&env, &target) {
            if l.eta != 0 {
                let kept = Limit {
                    amount: l.amount,
                    pending: 0,
                    eta: 0,
                };
                put(&env, &DataKey::Limit(target.clone()), &kept);
            }
        }
        if let Some(from) = env.storage().persistent().get::<_, u64>(&key) {
            if from > env.ledger().timestamp() {
                env.storage().persistent().remove(&key);
            }
        }
        Vetoed { target, id }.publish(&env);
    }

    // ---- Recovery ----------------------------------------------------------

    /// Proposes a new key pair; it can be installed after `delay`. On a frozen
    /// vault it also cancels an unfreeze that is still waiting, so keys that
    /// asked to unfreeze first cannot open the vault before the recovery ends.
    pub fn start_recovery(env: Env, signers: Signers) {
        let config = config(&env);
        config.recovery.require_auth();
        if Self::frozen(env.clone()) {
            env.storage().instance().remove(&DataKey::Unfreeze);
        }
        let eta = env.ledger().timestamp() + config.delay;
        RecoveryStarted {
            ed: signers.ed.clone(),
            pq_hash: sha256(&env, &signers.pq),
            eta,
        }
        .publish(&env);
        env.storage()
            .instance()
            .set(&DataKey::Recovery, &Recovery { signers, eta });
    }

    /// Anyone may install a recovery whose delay has passed.
    pub fn finish_recovery(env: Env) -> Result<(), VaultError> {
        let r: Recovery = env
            .storage()
            .instance()
            .get(&DataKey::Recovery)
            .ok_or(VaultError::NoRecovery)?;
        if env.ledger().timestamp() < r.eta {
            return Err(VaultError::RecoveryNotReady);
        }
        env.storage().instance().remove(&DataKey::Recovery);
        let event = Rotated {
            ed: r.signers.ed.clone(),
            pq_hash: sha256(&env, &r.signers.pq),
        };
        set_signers(&env, &r.signers);
        event.publish(&env);
        Ok(())
    }
}

#[contractimpl]
impl CustomAccountInterface for Vault {
    type Signature = HybridSig;
    type Error = VaultError;

    /// Both signature checks trap on a bad signature. Then every action the
    /// signature would authorize is checked against the policy: a `transfer`
    /// out of the vault to an active destination within today's limit, or a
    /// call to the vault itself (whose functions apply their own delays).
    fn __check_auth(
        env: Env,
        payload: Hash<32>,
        sig: HybridSig,
        contexts: Vec<Context>,
    ) -> Result<(), VaultError> {
        let signers = Self::signers(env.clone())?;
        let msg: Bytes = payload.to_bytes().into();
        env.crypto().ed25519_verify(&signers.ed, &msg, &sig.ed);
        env.crypto()
            .ml_dsa_65_verify(&signers.pq, &msg, &sig.pq, &Bytes::new(&env));

        let me = env.current_contract_address();
        for context in contexts.iter() {
            let Context::Contract(c) = context else {
                return Err(VaultError::NotPermitted);
            };
            if c.contract == me {
                continue;
            }
            if c.fn_name != symbol_short!("transfer") || c.args.len() != 3 {
                return Err(VaultError::NotPermitted);
            }
            // Only the vault's own funds: a contract that asks for the vault's
            // authorization on someone else's transfer is refused.
            let from = Address::try_from_val(&env, &c.args.get_unchecked(0))
                .map_err(|_| VaultError::NotPermitted)?;
            if from != me {
                return Err(VaultError::NotPermitted);
            }
            if Self::frozen(env.clone()) {
                return Err(VaultError::Frozen);
            }
            let to = MuxedAddress::try_from_val(&env, &c.args.get_unchecked(1))
                .map_err(|_| VaultError::NotPermitted)?;
            let amount = i128::try_from_val(&env, &c.args.get_unchecked(2))
                .map_err(|_| VaultError::NotPermitted)?;
            check_destination(&env, &to)?;
            spend(&env, &c.contract, amount)?;
        }
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }
}

fn allowed_key(destination: &MuxedAddress) -> DataKey {
    DataKey::Allowed(destination.address(), destination.id())
}

fn check_destination(env: &Env, to: &MuxedAddress) -> Result<(), VaultError> {
    let key = allowed_key(to);
    match env.storage().persistent().get::<_, u64>(&key) {
        Some(from) if from <= env.ledger().timestamp() => {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            Ok(())
        }
        _ => Err(VaultError::DestinationNotAllowed),
    }
}

/// Adds `amount` to today's spending of `asset`, refusing anything over the limit.
fn spend(env: &Env, asset: &Address, amount: i128) -> Result<(), VaultError> {
    if amount <= 0 {
        return Err(VaultError::InvalidAmount);
    }
    let limit = current_limit(env, asset).map_or(0, |l| l.amount);
    let total = spent_today(env, asset)
        .checked_add(amount)
        .ok_or(VaultError::OverDailyLimit)?;
    if total > limit {
        return Err(VaultError::OverDailyLimit);
    }
    let day = env.ledger().timestamp() / DAY;
    put(
        env,
        &DataKey::Spent(asset.clone()),
        &Spent { day, amount: total },
    );
    // The limit is only read here, and it must live as long as the vault is used.
    env.storage().persistent().extend_ttl(
        &DataKey::Limit(asset.clone()),
        TTL_THRESHOLD,
        TTL_EXTEND_TO,
    );
    Ok(())
}

fn spent_today(env: &Env, asset: &Address) -> i128 {
    let day = env.ledger().timestamp() / DAY;
    env.storage()
        .persistent()
        .get::<_, Spent>(&DataKey::Spent(asset.clone()))
        .filter(|s| s.day == day)
        .map_or(0, |s| s.amount)
}

/// The stored limit, with a raise whose delay has passed already applied.
fn current_limit(env: &Env, asset: &Address) -> Option<Limit> {
    let l: Limit = env
        .storage()
        .persistent()
        .get(&DataKey::Limit(asset.clone()))?;
    if l.eta != 0 && env.ledger().timestamp() >= l.eta {
        return Some(Limit {
            amount: l.pending,
            pending: 0,
            eta: 0,
        });
    }
    Some(l)
}

fn config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn set_signers(env: &Env, signers: &Signers) {
    env.storage().instance().set(&DataKey::Signers, signers);
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn put<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn sha256(env: &Env, pq: &BytesN<1952>) -> BytesN<32> {
    env.crypto().sha256(&pq.clone().into()).to_bytes()
}

#[cfg(test)]
mod test;
