extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, MuxedAddress as _},
    token, Address, IntoVal, MuxedAddress, Val,
};

struct Fixture {
    env: Env,
    vault: Address,
    payload: BytesN<32>,
    sig: HybridSig,
}

fn setup() -> Fixture {
    let env = Env::default();
    let ed = BytesN::from_array(&env, include_bytes!("../fixtures/ed_pk.bin"));
    let pq = BytesN::from_array(&env, include_bytes!("../fixtures/pq_pk.bin"));
    let vault = env.register(Vault, (ed, pq));
    let payload = BytesN::from_array(&env, include_bytes!("../fixtures/payload.bin"));
    let sig = HybridSig {
        ed: BytesN::from_array(&env, include_bytes!("../fixtures/ed_sig.bin")),
        pq: BytesN::from_array(&env, include_bytes!("../fixtures/pq_sig.bin")),
    };
    Fixture { env, vault, payload, sig }
}

fn check(f: &Fixture, sig: HybridSig) -> bool {
    let s: Val = sig.into_val(&f.env);
    f.env
        .try_invoke_contract_check_auth::<VaultError>(&f.vault, &f.payload, s, &Vec::new(&f.env))
        .is_ok()
}

#[test]
fn both_keys_release() {
    let f = setup();
    f.env.cost_estimate().budget().reset_default();
    assert!(check(&f, f.sig.clone()));
    std::println!(
        "hybrid __check_auth: {} cpu instructions",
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
fn signers_are_readable() {
    let f = setup();
    let s = VaultClient::new(&f.env, &f.vault).signers();
    assert_eq!(s.ed.to_array(), *include_bytes!("../fixtures/ed_pk.bin"));
}

#[test]
fn rotate_requires_the_vault_itself() {
    let f = setup();
    let client = VaultClient::new(&f.env, &f.vault);
    let s = client.signers();
    assert!(client.try_rotate(&s.ed, &s.pq).is_err());
}

#[test]
fn rotate_swaps_keys_and_old_signature_stops_working() {
    let f = setup();
    let client = VaultClient::new(&f.env, &f.vault);
    let new_pq = BytesN::from_array(&f.env, include_bytes!("../fixtures/pq_other_pk.bin"));
    let ed = client.signers().ed;

    f.env.mock_all_auths();
    client.rotate(&ed, &new_pq);
    assert_eq!(f.env.events().all().events().len(), 1);
    assert_eq!(f.env.auths()[0].0, f.vault);
    assert_eq!(client.signers().pq, new_pq);

    // The old ML-DSA signature no longer opens the vault; the new key's does.
    assert!(!check(&f, f.sig.clone()));
    let mut sig = f.sig.clone();
    sig.pq = BytesN::from_array(&f.env, include_bytes!("../fixtures/pq_other_sig.bin"));
    assert!(check(&f, sig));
}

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
        xlm.transfer(&customer, &MuxedAddress::new(f.vault.clone(), id), &amount);
    }
    assert_eq!(xlm.balance(&f.vault), 150);
}
