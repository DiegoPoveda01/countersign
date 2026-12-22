extern crate std;

use super::*;
use soroban_sdk::{Address, IntoVal, Val};

// The same keys and signatures as the vault's tests.
macro_rules! fixture {
    ($env:expr, $name:literal) => {
        BytesN::from_array(
            $env,
            include_bytes!(concat!("../../vault/fixtures/", $name)),
        )
    };
}

fn setup() -> (Env, Address) {
    let env = Env::default();
    let signers = Signers {
        ed: fixture!(&env, "ed_pk.bin"),
        pq: fixture!(&env, "pq_pk.bin"),
    };
    let role = env.register(Role, (signers,));
    (env, role)
}

fn check(env: &Env, role: &Address, ed: BytesN<64>, pq: BytesN<3309>) -> bool {
    let sig: Val = HybridSig { ed, pq }.into_val(env);
    let payload: BytesN<32> = fixture!(env, "payload.bin");
    env.try_invoke_contract_check_auth::<RoleError>(role, &payload, sig, &Vec::new(env))
        .is_ok()
}

#[test]
fn both_keys_approve() {
    let (env, role) = setup();
    let (ed, pq) = (fixture!(&env, "ed_sig.bin"), fixture!(&env, "pq_sig.bin"));
    assert!(check(&env, &role, ed, pq));
}

#[test]
fn a_broken_ed25519_key_alone_is_rejected() {
    let (env, role) = setup();
    let ed: BytesN<64> = fixture!(&env, "ed_sig.bin");
    let blank = BytesN::from_array(&env, &[0; 3309]);
    assert!(!check(&env, &role, ed.clone(), blank));
    assert!(!check(&env, &role, ed, fixture!(&env, "pq_other_sig.bin")));
}

#[test]
fn the_ml_dsa_key_alone_is_rejected() {
    let (env, role) = setup();
    let blank = BytesN::from_array(&env, &[0; 64]);
    assert!(!check(&env, &role, blank, fixture!(&env, "pq_sig.bin")));
}
