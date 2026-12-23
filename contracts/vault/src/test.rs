extern crate std;

use super::*;
use soroban_sdk::{
    auth::ContractContext,
    map,
    testutils::{
        storage::Persistent as _, Address as _, Events as _, Ledger as _, MuxedAddress as _,
    },
    token, vec, Address, IntoVal, MuxedAddress, Symbol, Val,
};

const LIMIT: i128 = 100;
const DELAY: u64 = 86_400;
const START: u64 = 1_800_000_000;

struct Fixture {
    env: Env,
    vault: Address,
    payload: BytesN<32>,
    sig: HybridSig,
    asset: Address,
    treasury: Address,
    guardian: Address,
    recovery: Address,
}

fn pk(env: &Env) -> Signers {
    Signers {
        ed: BytesN::from_array(env, include_bytes!("../fixtures/ed_pk.bin")),
        pq: BytesN::from_array(env, include_bytes!("../fixtures/pq_pk.bin")),
    }
}

fn setup() -> Fixture {
    let env = Env::default();
    env.ledger().set_timestamp(START);
    let asset = Address::generate(&env);
    let treasury = Address::generate(&env);
    let guardian = Address::generate(&env);
    let recovery = Address::generate(&env);
    let config = Config {
        guardian: guardian.clone(),
        recovery: recovery.clone(),
        delay: DELAY,
    };
    let limits = map![&env, (asset.clone(), LIMIT)];
    let allowed = vec![&env, treasury.clone()];
    let vault = env.register(Vault, (pk(&env), config, limits, allowed));
    let payload = BytesN::from_array(&env, include_bytes!("../fixtures/payload.bin"));
    let sig = HybridSig {
        ed: BytesN::from_array(&env, include_bytes!("../fixtures/ed_sig.bin")),
        pq: BytesN::from_array(&env, include_bytes!("../fixtures/pq_sig.bin")),
    };
    Fixture {
        env,
        vault,
        payload,
        sig,
        asset,
        treasury,
        guardian,
        recovery,
    }
}

fn auth(f: &Fixture, sig: HybridSig, contexts: Vec<Context>) -> Result<(), VaultError> {
    let s: Val = sig.into_val(&f.env);
    f.env
        .try_invoke_contract_check_auth::<VaultError>(&f.vault, &f.payload, s, &contexts)
        .map_err(|e| e.expect("contract error"))
}

fn check(f: &Fixture, sig: HybridSig) -> bool {
    let s: Val = sig.into_val(&f.env);
    f.env
        .try_invoke_contract_check_auth::<VaultError>(&f.vault, &f.payload, s, &Vec::new(&f.env))
        .is_ok()
}

fn call(f: &Fixture, contract: &Address, name: &str, args: Vec<Val>) -> Vec<Context> {
    vec![
        &f.env,
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name: Symbol::new(&f.env, name),
            args,
        }),
    ]
}

/// The authorization contexts of `asset.transfer(vault, to, amount)`.
fn transfer(f: &Fixture, to: Val, amount: i128) -> Vec<Context> {
    let args = vec![
        &f.env,
        f.vault.into_val(&f.env),
        to,
        amount.into_val(&f.env),
    ];
    call(f, &f.asset, "transfer", args)
}

fn withdraw(f: &Fixture, to: &Address, amount: i128) -> Result<(), VaultError> {
    auth(f, f.sig.clone(), transfer(f, to.into_val(&f.env), amount))
}

fn client(f: &Fixture) -> VaultClient<'_> {
    VaultClient::new(&f.env, &f.vault)
}

// ---- Both keys -------------------------------------------------------------

#[test]
fn both_keys_release() {
    let f = setup();
    f.env.cost_estimate().budget().reset_default();
    assert_eq!(withdraw(&f, &f.treasury, 10), Ok(()));
    std::println!(
        "hybrid __check_auth with policy: {} cpu instructions",
        f.env.cost_estimate().budget().cpu_instruction_cost()
    );
}

#[test]
fn stolen_ed25519_key_alone_is_rejected() {
    let f = setup();
    let mut sig = f.sig.clone();
    sig.pq = BytesN::from_array(&f.env, &[0u8; 3309]);
    assert!(!check(&f, sig));
}

#[test]
fn ml_dsa_key_alone_is_rejected() {
    let f = setup();
    let mut sig = f.sig.clone();
    sig.ed = BytesN::from_array(&f.env, &[0u8; 64]);
    assert!(!check(&f, sig));
}

#[test]
fn ml_dsa_signature_from_another_key_is_rejected() {
    let f = setup();
    let mut sig = f.sig.clone();
    sig.pq = BytesN::from_array(&f.env, include_bytes!("../fixtures/pq_other_sig.bin"));
    assert!(!check(&f, sig));
}

#[test]
fn signature_over_another_payload_is_rejected() {
    let mut f = setup();
    f.payload = BytesN::from_array(&f.env, &[1u8; 32]);
    assert!(!check(&f, f.sig.clone()));
}

#[test]
fn signers_and_config_are_readable() {
    let f = setup();
    let c = client(&f);
    assert_eq!(
        c.signers().ed.to_array(),
        *include_bytes!("../fixtures/ed_pk.bin")
    );
    assert_eq!(c.config().delay, DELAY);
    assert_eq!(c.allowed_from(&f.treasury), Some(0));
    assert!(!c.frozen());
}

// ---- Policy on withdrawals -------------------------------------------------

#[test]
fn unknown_destination_is_rejected_even_with_both_keys() {
    let f = setup();
    let thief = Address::generate(&f.env);
    assert_eq!(
        withdraw(&f, &thief, 1),
        Err(VaultError::DestinationNotAllowed)
    );
}

/// An exchange account serves many customers. A thief with an account there
/// must not be able to withdraw to their own id.
#[test]
fn muxed_destination_needs_its_own_approval() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    let exchange = Address::generate(&f.env);
    let ours = MuxedAddress::new(exchange.clone(), 42);
    let thiefs = MuxedAddress::new(exchange.clone(), 43);
    c.allow(&ours);
    f.env.ledger().set_timestamp(START + DELAY);

    let to = |m: &MuxedAddress| auth(&f, f.sig.clone(), transfer(&f, m.into_val(&f.env), 5));
    assert_eq!(to(&ours), Ok(()));
    assert_eq!(to(&thiefs), Err(VaultError::DestinationNotAllowed));
    assert_eq!(
        withdraw(&f, &exchange, 5),
        Err(VaultError::DestinationNotAllowed),
        "the plain address was not approved"
    );
    let tagged = MuxedAddress::new(f.treasury.clone(), 1);
    assert_eq!(to(&tagged), Err(VaultError::DestinationNotAllowed));

    c.disallow(&ours);
    assert_eq!(to(&ours), Err(VaultError::DestinationNotAllowed));
}

#[test]
fn guardian_vetoes_a_pending_muxed_destination() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    let exchange = Address::generate(&f.env);
    let (a, b) = (
        MuxedAddress::new(exchange.clone(), 1),
        MuxedAddress::new(exchange, 2),
    );
    c.allow(&a);
    c.allow(&b);
    c.veto(&a);
    assert_eq!(c.allowed_from(&a), None);
    assert_eq!(c.allowed_from(&b), Some(START + DELAY));
}

#[test]
fn daily_limit_adds_up_and_resets_the_next_day() {
    let f = setup();
    assert_eq!(withdraw(&f, &f.treasury, 60), Ok(()));
    assert_eq!(
        withdraw(&f, &f.treasury, 41),
        Err(VaultError::OverDailyLimit)
    );
    assert_eq!(withdraw(&f, &f.treasury, 40), Ok(()));
    assert_eq!(client(&f).policy(&f.asset).spent_today, LIMIT);

    f.env.ledger().set_timestamp(START + DAY);
    assert_eq!(client(&f).policy(&f.asset).spent_today, 0);
    assert_eq!(withdraw(&f, &f.treasury, 100), Ok(()));
}

#[test]
fn asset_without_a_limit_cannot_leave() {
    let f = setup();
    let other = Address::generate(&f.env);
    let args = vec![
        &f.env,
        f.vault.into_val(&f.env),
        f.treasury.into_val(&f.env),
        1i128.into_val(&f.env),
    ];
    let ctx = call(&f, &other, "transfer", args);
    assert_eq!(
        auth(&f, f.sig.clone(), ctx),
        Err(VaultError::OverDailyLimit)
    );
}

#[test]
fn each_asset_has_its_own_daily_limit() {
    let f = setup();
    let usdc = Address::generate(&f.env);
    let config = client(&f).config();
    let limits = map![&f.env, (f.asset.clone(), LIMIT), (usdc.clone(), 5_000i128)];
    let allowed = vec![&f.env, f.treasury.clone()];
    let vault = f.env.register(Vault, (pk(&f.env), config, limits, allowed));
    let f = Fixture { vault, ..f };
    let usdc_out = |amount: i128| {
        let args = vec![
            &f.env,
            f.vault.into_val(&f.env),
            f.treasury.into_val(&f.env),
            amount.into_val(&f.env),
        ];
        auth(&f, f.sig.clone(), call(&f, &usdc, "transfer", args))
    };

    assert_eq!(withdraw(&f, &f.treasury, LIMIT), Ok(()));
    assert_eq!(
        withdraw(&f, &f.treasury, 1),
        Err(VaultError::OverDailyLimit)
    );
    // XLM is used up for today; USDC still has its own 5,000.
    assert_eq!(usdc_out(4_000), Ok(()));
    assert_eq!(usdc_out(1_001), Err(VaultError::OverDailyLimit));
    assert_eq!(client(&f).policy(&usdc).spent_today, 4_000);
    assert_eq!(client(&f).policy(&f.asset).spent_today, LIMIT);
}

#[test]
fn approve_and_other_calls_are_not_permitted() {
    let f = setup();
    let args = vec![
        &f.env,
        f.vault.into_val(&f.env),
        f.treasury.into_val(&f.env),
        1_000i128.into_val(&f.env),
        0u32.into_val(&f.env),
    ];
    let ctx = call(&f, &f.asset, "approve", args);
    assert_eq!(auth(&f, f.sig.clone(), ctx), Err(VaultError::NotPermitted));
}

#[test]
fn zero_or_negative_amounts_are_rejected() {
    let f = setup();
    assert_eq!(withdraw(&f, &f.treasury, 0), Err(VaultError::InvalidAmount));
    assert_eq!(
        withdraw(&f, &f.treasury, -5),
        Err(VaultError::InvalidAmount)
    );
}

#[test]
fn calls_to_the_vault_itself_pass_the_policy() {
    let f = setup();
    let args = vec![&f.env, f.treasury.into_val(&f.env)];
    let ctx = call(&f, &f.vault, "disallow", args);
    assert_eq!(auth(&f, f.sig.clone(), ctx), Ok(()));
}

// ---- Changing the policy ---------------------------------------------------

#[test]
fn policy_changes_need_the_vault_itself() {
    let f = setup();
    let c = client(&f);
    assert!(c.try_set_limit(&f.asset, &1_000).is_err());
    assert!(c.try_allow(Address::generate(&f.env)).is_err());
    assert!(c.try_unfreeze().is_err());
}

#[test]
fn new_destination_waits_for_the_delay() {
    let f = setup();
    f.env.mock_all_auths();
    let exchange = Address::generate(&f.env);
    client(&f).allow(&exchange);
    assert_eq!(client(&f).allowed_from(&exchange), Some(START + DELAY));
    assert_eq!(
        withdraw(&f, &exchange, 1),
        Err(VaultError::DestinationNotAllowed)
    );

    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(withdraw(&f, &exchange, 1), Ok(()));
}

#[test]
fn removing_a_destination_is_immediate() {
    let f = setup();
    f.env.mock_all_auths();
    client(&f).disallow(&f.treasury);
    assert_eq!(
        withdraw(&f, &f.treasury, 1),
        Err(VaultError::DestinationNotAllowed)
    );
}

#[test]
fn transfers_in_one_authorization_share_the_daily_limit() {
    let f = setup();
    let mut contexts = transfer(&f, f.treasury.into_val(&f.env), 60);
    contexts.append(&transfer(&f, f.treasury.into_val(&f.env), 41));
    assert_eq!(
        auth(&f, f.sig.clone(), contexts),
        Err(VaultError::OverDailyLimit)
    );
    assert_eq!(
        client(&f).policy(&f.asset).spent_today,
        0,
        "a refused authorization spends nothing"
    );
}

#[test]
fn transfer_of_someone_elses_funds_is_refused() {
    let f = setup();
    let other = Address::generate(&f.env);
    let args = vec![
        &f.env,
        other.into_val(&f.env),
        f.treasury.into_val(&f.env),
        1i128.into_val(&f.env),
    ];
    let contexts = call(&f, &f.asset, "transfer", args);
    assert_eq!(
        auth(&f, f.sig.clone(), contexts),
        Err(VaultError::NotPermitted)
    );
}

#[test]
fn raising_the_limit_waits_lowering_it_does_not() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.set_limit(&f.asset, &500);
    let p = c.policy(&f.asset);
    assert_eq!(
        (p.limit, p.pending_limit, p.pending_eta),
        (LIMIT, 500, START + DELAY)
    );
    assert_eq!(
        withdraw(&f, &f.treasury, 200),
        Err(VaultError::OverDailyLimit)
    );

    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(c.policy(&f.asset).limit, 500);
    assert_eq!(withdraw(&f, &f.treasury, 200), Ok(()));

    c.set_limit(&f.asset, &10);
    assert_eq!(c.policy(&f.asset).limit, 10);
}

// ---- Guardian --------------------------------------------------------------

#[test]
fn guardian_freezes_and_only_both_keys_unfreeze() {
    let f = setup();
    let c = client(&f);
    assert!(c.try_freeze().is_err(), "freeze needs the guardian");

    f.env.mock_all_auths();
    c.freeze();
    assert_eq!(f.env.auths()[0].0, f.guardian);
    assert_eq!(withdraw(&f, &f.treasury, 1), Err(VaultError::Frozen));

    c.unfreeze();
    assert_eq!(f.env.auths()[0].0, f.vault);
    assert_eq!(c.unfreeze_at(), Some(START + DELAY));
    f.env.ledger().set_timestamp(START + DELAY - 1);
    assert_eq!(
        withdraw(&f, &f.treasury, 1),
        Err(VaultError::Frozen),
        "unfreezing waits"
    );
    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(withdraw(&f, &f.treasury, 1), Ok(()));
}

#[test]
fn a_new_freeze_cancels_a_waiting_unfreeze() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.freeze();
    c.unfreeze();
    f.env.ledger().set_timestamp(START + 10);
    c.freeze();
    assert_eq!(c.unfreeze_at(), None);
    f.env.ledger().set_timestamp(START + DELAY);
    assert!(c.frozen());
}

/// Both keys stolen: the guardian freezes and the recovery address takes the
/// vault back; the stolen keys cannot rotate, cancel the recovery or unfreeze.
#[test]
fn stolen_keys_cannot_outrun_a_freeze_and_a_recovery() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.freeze();
    c.start_recovery(&replacement(&f.env));

    let s = replacement(&f.env);
    assert_eq!(c.try_rotate(&s.ed, &s.pq), Err(Ok(VaultError::Frozen)));
    assert_eq!(c.try_cancel_recovery(), Err(Ok(VaultError::Frozen)));
    assert_eq!(c.try_unfreeze(), Err(Ok(VaultError::RecoveryPending)));

    f.env.ledger().set_timestamp(START + DELAY);
    c.finish_recovery();
    assert_eq!(c.signers(), replacement(&f.env));
    assert!(c.frozen(), "the new keys unfreeze, after the delay");
}

/// The keys may ask to unfreeze before the recovery address reacts. The
/// recovery then cancels that unfreeze.
#[test]
fn a_recovery_cancels_an_unfreeze_requested_before_it() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.freeze();
    c.unfreeze();
    f.env.ledger().set_timestamp(START + 10);
    c.start_recovery(&replacement(&f.env));
    assert_eq!(c.unfreeze_at(), None);

    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(withdraw(&f, &f.treasury, 1), Err(VaultError::Frozen));
    assert_eq!(c.try_cancel_recovery(), Err(Ok(VaultError::Frozen)));
    f.env.ledger().set_timestamp(START + 10 + DELAY);
    c.finish_recovery();
    assert_eq!(c.signers(), replacement(&f.env));
}

#[test]
fn a_recovery_does_not_refreeze_an_open_vault() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.freeze();
    c.unfreeze();
    f.env.ledger().set_timestamp(START + DELAY);
    c.start_recovery(&replacement(&f.env));
    assert!(!c.frozen());
}

#[test]
fn keys_and_recovery_together_replace_a_hostile_guardian() {
    let f = setup();
    let c = client(&f);
    let next = Address::generate(&f.env);
    assert!(c.try_replace_guardian(&next).is_err());

    f.env.mock_all_auths();
    c.freeze();
    c.replace_guardian(&next);
    let signed: std::vec::Vec<_> = f.env.auths().into_iter().map(|a| a.0).collect();
    assert_eq!(signed, [f.vault.clone(), f.recovery.clone()]);
    assert_eq!(c.config().guardian, next);
    assert!(c.frozen(), "opening the vault still waits for the delay");

    c.unfreeze();
    c.freeze();
    assert_eq!(f.env.auths()[0].0, next);
    assert!(c.try_replace_guardian(&f.recovery).is_err());
}

/// A stolen recovery key can propose again after every veto, and each proposal
/// cancels the waiting unfreeze. The keys and the guardian end that.
#[test]
fn keys_and_guardian_together_replace_a_hostile_recovery_address() {
    let f = setup();
    let c = client(&f);
    let next = Address::generate(&f.env);
    assert!(c.try_replace_recovery(&next).is_err());

    f.env.mock_all_auths();
    c.freeze();
    c.unfreeze();
    c.start_recovery(&replacement(&f.env));
    assert_eq!(c.unfreeze_at(), None, "the hostile proposal blocks opening");

    c.replace_recovery(&next);
    let signed: std::vec::Vec<_> = f.env.auths().into_iter().map(|a| a.0).collect();
    assert_eq!(signed, [f.vault.clone(), f.guardian.clone()]);
    assert_eq!(c.config().recovery, next);
    assert_eq!(c.recovery(), None, "its proposal goes with it");
    c.unfreeze();
    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(withdraw(&f, &f.treasury, 1), Ok(()));

    c.start_recovery(&replacement(&f.env));
    assert_eq!(f.env.auths()[0].0, next);
    assert!(c.try_replace_recovery(&f.guardian).is_err());
}

#[test]
fn a_frozen_vault_accepts_no_policy_change() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    let thief = Address::generate(&f.env);
    c.freeze();
    assert_eq!(c.try_allow(&thief), Err(Ok(VaultError::Frozen)));
    assert_eq!(c.try_set_limit(&f.asset, &500), Err(Ok(VaultError::Frozen)));
    assert_eq!(c.allowed_from(&thief), None);
    assert_eq!(c.policy(&f.asset).pending_limit, 0);

    // stolen keys cannot wipe the policy either, to keep the vault shut after a recovery
    assert_eq!(c.try_set_limit(&f.asset, &0), Err(Ok(VaultError::Frozen)));
    assert_eq!(c.try_disallow(&f.treasury), Err(Ok(VaultError::Frozen)));
    assert_eq!(c.policy(&f.asset).limit, LIMIT);
    assert_eq!(c.allowed_from(&f.treasury), Some(0));
}

#[test]
fn rotate_drops_a_waiting_recovery() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.start_recovery(&Signers {
        ed: BytesN::from_array(&f.env, &[7; 32]),
        pq: pk(&f.env).pq,
    });
    let next = replacement(&f.env);
    c.rotate(&next.ed, &next.pq);
    f.env.ledger().set_timestamp(START + 2 * DELAY);
    assert_eq!(c.try_finish_recovery(), Err(Ok(VaultError::NoRecovery)));
    assert_eq!(c.signers(), next);
}

/// A vault in daily use must not lose its limit entry to state expiry.
#[test]
fn a_withdrawal_keeps_the_limit_alive() {
    let f = setup();
    let ttl = || {
        f.env.as_contract(&f.vault, || {
            let key = DataKey::Limit(f.asset.clone());
            f.env.storage().persistent().get_ttl(&key)
        })
    };
    let sequence = f.env.ledger().sequence();
    f.env
        .ledger()
        .set_sequence_number(sequence + TTL_EXTEND_TO - TTL_THRESHOLD + 1);
    assert!(ttl() < TTL_THRESHOLD);
    assert_eq!(withdraw(&f, &f.treasury, 1), Ok(()));
    assert_eq!(ttl(), TTL_EXTEND_TO);
}

fn deploy_with(guardian_is_recovery: bool, delay: u64) {
    let env = Env::default();
    let guardian = Address::generate(&env);
    let recovery = if guardian_is_recovery {
        guardian.clone()
    } else {
        Address::generate(&env)
    };
    let config = Config {
        guardian,
        recovery,
        delay,
    };
    let limits: Map<Address, i128> = Map::new(&env);
    let allowed: Vec<Address> = Vec::new(&env);
    env.register(Vault, (pk(&env), config, limits, allowed));
}

#[test]
fn the_longest_delay_deploys() {
    deploy_with(false, MAX_DELAY);
}

#[test]
#[should_panic]
fn a_vault_without_a_delay_does_not_deploy() {
    deploy_with(false, 0);
}

#[test]
#[should_panic]
fn a_vault_with_an_endless_delay_does_not_deploy() {
    deploy_with(false, MAX_DELAY + 1);
}

#[test]
#[should_panic]
fn one_account_cannot_be_guardian_and_recovery() {
    deploy_with(true, DELAY);
}

#[test]
fn guardian_vetoes_a_recovery() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    c.start_recovery(&replacement(&f.env));
    c.veto(&f.recovery);
    assert_eq!(f.env.auths()[0].0, f.guardian);
    assert_eq!(c.recovery(), None);
}

#[test]
fn guardian_vetoes_pending_changes_but_not_active_ones() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    let exchange = Address::generate(&f.env);
    c.allow(&exchange);
    c.set_limit(&f.asset, &500);

    c.veto(&exchange);
    assert_eq!(f.env.auths()[0].0, f.guardian);
    c.veto(&f.asset);
    c.veto(&f.treasury);
    assert_eq!(c.allowed_from(&exchange), None);
    assert_eq!(c.policy(&f.asset).pending_limit, 0);
    assert_eq!(
        c.allowed_from(&f.treasury),
        Some(0),
        "active destinations stay"
    );

    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(c.policy(&f.asset).limit, LIMIT);
}

// ---- Keys: rotation and recovery -------------------------------------------

#[test]
fn rotate_requires_the_vault_itself() {
    let f = setup();
    let c = client(&f);
    let s = c.signers();
    assert!(c.try_rotate(&s.ed, &s.pq).is_err());
}

#[test]
fn rotate_swaps_keys_and_old_signature_stops_working() {
    let f = setup();
    let c = client(&f);
    let new_pq = BytesN::from_array(&f.env, include_bytes!("../fixtures/pq_other_pk.bin"));
    let ed = c.signers().ed;

    f.env.mock_all_auths();
    c.rotate(&ed, &new_pq);
    assert_eq!(f.env.events().all().events().len(), 1);
    assert_eq!(f.env.auths()[0].0, f.vault);
    assert_eq!(c.signers().pq, new_pq);

    // The old ML-DSA signature no longer opens the vault; the new key's does.
    assert!(!check(&f, f.sig.clone()));
    let mut sig = f.sig.clone();
    sig.pq = BytesN::from_array(&f.env, include_bytes!("../fixtures/pq_other_sig.bin"));
    assert!(check(&f, sig));
}

fn replacement(env: &Env) -> Signers {
    Signers {
        ed: pk(env).ed,
        pq: BytesN::from_array(env, include_bytes!("../fixtures/pq_other_pk.bin")),
    }
}

#[test]
fn lost_ml_dsa_key_is_recovered_after_the_delay() {
    let f = setup();
    let c = client(&f);
    assert!(
        c.try_start_recovery(&replacement(&f.env)).is_err(),
        "needs the recovery address"
    );

    f.env.mock_all_auths();
    c.start_recovery(&replacement(&f.env));
    assert_eq!(f.env.auths()[0].0, f.recovery);
    assert_eq!(c.recovery().unwrap().eta, START + DELAY);
    assert_eq!(
        c.try_finish_recovery(),
        Err(Ok(VaultError::RecoveryNotReady))
    );

    f.env.ledger().set_timestamp(START + DELAY);
    c.finish_recovery();
    assert_eq!(c.signers(), replacement(&f.env));
    assert_eq!(c.recovery(), None);

    let mut sig = f.sig.clone();
    sig.pq = BytesN::from_array(&f.env, include_bytes!("../fixtures/pq_other_sig.bin"));
    assert!(check(&f, sig));
}

#[test]
fn current_keys_cancel_a_hostile_recovery() {
    let f = setup();
    f.env.mock_all_auths();
    let c = client(&f);
    assert_eq!(c.try_cancel_recovery(), Err(Ok(VaultError::NoRecovery)));
    c.start_recovery(&replacement(&f.env));
    c.cancel_recovery();
    assert_eq!(f.env.auths()[0].0, f.vault);

    f.env.ledger().set_timestamp(START + DELAY);
    assert_eq!(c.try_finish_recovery(), Err(Ok(VaultError::NoRecovery)));
    assert_eq!(c.signers(), pk(&f.env));
}

// ---- Deposits --------------------------------------------------------------

#[test]
fn deposits_to_muxed_addresses_land_in_the_vault() {
    let f = setup();
    let env = &f.env;
    env.mock_all_auths();
    let issuer = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(issuer.clone());
    let xlm = token::Client::new(env, &sac.address());
    let customer = Address::generate(env);
    token::StellarAssetClient::new(env, &sac.address()).mint(&customer, &1_000);

    for (id, amount) in [(1001u64, 50i128), (1002, 100)] {
        xlm.transfer(&customer, MuxedAddress::new(f.vault.clone(), id), &amount);
    }
    assert_eq!(xlm.balance(&f.vault), 150);
}

// ---- A real token, end to end ----------------------------------------------

/// A vault holding 1,000 of a real Stellar asset contract, allowed to send
/// `LIMIT` a day to `f.treasury`. Nothing is mocked from here on.
fn funded() -> Fixture {
    let mut f = setup();
    let sac = f
        .env
        .register_stellar_asset_contract_v2(Address::generate(&f.env));
    f.asset = sac.address();
    let config = Config {
        guardian: f.guardian.clone(),
        recovery: f.recovery.clone(),
        delay: DELAY,
    };
    let limits = map![&f.env, (f.asset.clone(), LIMIT)];
    let allowed = vec![&f.env, f.treasury.clone()];
    f.vault = f.env.register(Vault, (pk(&f.env), config, limits, allowed));
    f.env.mock_all_auths();
    token::StellarAssetClient::new(&f.env, &f.asset).mint(&f.vault, &1_000);
    f.env.set_auths(&[]);
    f
}

/// Calls the token's `transfer(vault, to, amount)` with an authorization entry
/// signed at run time, as the network receives it. `pq_seed` picks the
/// ML-DSA-65 key: the vault's is `[7; 32]`.
fn pay(f: &Fixture, to: &Address, amount: i128, nonce: i64, pq_seed: [u8; 32]) -> bool {
    use ed25519_dalek::Signer as _;
    use ml_dsa::{signature::Signer as _, MlDsa65, SigningKey};
    use soroban_sdk::xdr;

    let env = &f.env;
    let args: Vec<Val> = vec![
        env,
        f.vault.into_val(env),
        to.into_val(env),
        amount.into_val(env),
    ];
    let invocation = xdr::SorobanAuthorizedInvocation {
        function: xdr::SorobanAuthorizedFunction::ContractFn(xdr::InvokeContractArgs {
            contract_address: (&f.asset).into(),
            function_name: "transfer".try_into().unwrap(),
            args: args.into(),
        }),
        sub_invocations: Default::default(),
    };
    let expiration = env.ledger().sequence() + 10;
    let preimage =
        xdr::HashIdPreimage::SorobanAuthorization(xdr::HashIdPreimageSorobanAuthorization {
            network_id: xdr::Hash(env.ledger().network_id().to_array()),
            nonce,
            signature_expiration_ledger: expiration,
            invocation: invocation.clone(),
        });
    let bytes = xdr::WriteXdr::to_xdr(&preimage, xdr::Limits::none()).unwrap();
    let payload = env
        .crypto()
        .sha256(&Bytes::from_slice(env, &bytes))
        .to_array();

    let ed = ed25519_dalek::SigningKey::from_bytes(&[3; 32]).sign(&payload);
    let pq = SigningKey::<MlDsa65>::from_seed(&pq_seed.into()).sign(&payload);
    let sig = HybridSig {
        ed: BytesN::from_array(env, &ed.to_bytes()),
        pq: BytesN::from_array(env, &pq.encode().into()),
    };
    let sig: Val = sig.into_val(env);
    env.set_auths(&[xdr::SorobanAuthorizationEntry {
        credentials: xdr::SorobanCredentials::Address(xdr::SorobanAddressCredentials {
            address: (&f.vault).into(),
            nonce,
            signature_expiration_ledger: expiration,
            signature: xdr::ScVal::try_from_val(env, &sig).unwrap(),
        }),
        root_invocation: invocation,
    }]);
    token::Client::new(env, &f.asset)
        .try_transfer(&f.vault, to, &amount)
        .is_ok()
}

#[test]
fn a_signed_withdrawal_moves_real_tokens() {
    let f = funded();
    let token = token::Client::new(&f.env, &f.asset);
    assert!(pay(&f, &f.treasury, 60, 1, [7; 32]));
    assert_eq!(token.balance(&f.treasury), 60);
    assert_eq!(token.balance(&f.vault), 940);

    // The day's limit counts what really left: 41 more is over it, 40 is not.
    assert!(!pay(&f, &f.treasury, 41, 2, [7; 32]));
    assert_eq!(token.balance(&f.vault), 940);
    assert!(pay(&f, &f.treasury, 40, 3, [7; 32]));
    assert_eq!(token.balance(&f.vault), 900);
}

#[test]
fn a_refused_withdrawal_moves_no_tokens() {
    let f = funded();
    let token = token::Client::new(&f.env, &f.asset);
    let thief = Address::generate(&f.env);
    // The right Ed25519 key with another ML-DSA-65 key; then both right keys
    // sending somewhere nobody approved.
    assert!(!pay(&f, &f.treasury, 10, 1, [8; 32]));
    assert!(!pay(&f, &thief, 10, 2, [7; 32]));
    assert_eq!(token.balance(&f.vault), 1_000);
    assert_eq!(token.balance(&f.treasury), 0);
    assert_eq!(token.balance(&thief), 0);
    // The same call with the right keys and place goes through.
    assert!(pay(&f, &f.treasury, 10, 3, [7; 32]));
}
