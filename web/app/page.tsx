import { Fragment } from "react";
import { BuiltOn } from "@/components/built-on";
import { LedgerField } from "@/components/ledger-field";
import { LiveLedger } from "@/components/live-ledger";
import { LivePolicy } from "@/components/live-policy";
import { SandboxLauncher } from "@/components/sandbox-launcher";
import { PageProgress, Reveal } from "@/components/reveal";
import { AddressArt, DepositArt, LockingDoor, ReleaseArt, Replay, Seal, SizeBars } from "@/components/section-art";
import { SmoothScroll } from "@/components/smooth-scroll";
import { VaultStory } from "@/components/vault-story";
import {
  ACTIONS,
  DEPOSITS,
  HYBRID_WITHDRAWAL,
  MAINNET,
  REFUSALS,
  SIZES,
  VAULT_ID,
  contractUrl,
  mainnetContract,
  mainnetTx,
  short,
  txUrl,
} from "@/lib/evidence";

const wrap = "mx-auto w-full max-w-[1180px] px-6 md:px-8";
const h2 = "text-[clamp(32px,3.8vw,48px)] leading-[1.04] font-semibold tracking-[-0.035em]";
const lead = "mt-4 max-w-[560px] text-[17px] leading-relaxed text-muted";

export default function Home() {
  return (
    <>
      <SmoothScroll />
      <LedgerField />
      <PageProgress />
      <header className="fixed inset-x-0 top-0 z-20 border-b border-line bg-ink/85 backdrop-blur-sm">
        <div className={`${wrap} flex items-center justify-between gap-4 py-4`}>
          <a href="#top" aria-label="Countersign, top of page" className="flex items-center gap-2.5">
            <Logo />
            <span className="text-[17px] font-semibold tracking-[-0.02em]">Countersign</span>
          </a>
          <nav className="hidden gap-7 text-sm text-muted md:flex">
            <a href="#sandbox">Try it</a>
            <a href="#how">How it works</a>
            <a href="#integrate">Integrate</a>
            <a href="#policy">Policy</a>
            <a href="#evidence">Evidence</a>
          </nav>
          <div className="flex items-center gap-4">
            <a href="https://github.com/DiegoPoveda01/countersign" target="_blank" rel="noreferrer" className="py-1 text-sm text-muted">
              GitHub
            </a>
            <span className="hidden rounded-md border border-[#1F3A2C] px-2 py-1 font-mono text-xs text-green sm:inline">testnet and mainnet</span>
          </div>
        </div>
      </header>

      <main>
        <VaultStory />
        <BuiltOn />

        <section id="sandbox" className="border-b border-line">
          <div className={`${wrap} grid gap-12 [&>*]:min-w-0 py-28 lg:grid-cols-[1fr_1.2fr]`}>
            <div>
              <h2 className={h2}>Break it yourself.</h2>
              <Reveal delay={0.15}>
                <p className={lead}>
                  Make a vault of your own on testnet in about 20 seconds, then play the thief. Your keys are generated in this tab and never
                  leave it. What passes is a real testnet transaction. What is refused was simulated against your vault by the
                  public RPC and never submitted; open it to read the answer.
                </p>
              </Reveal>
            </div>
            <Reveal delay={0.1}>
              <SandboxLauncher />
              <figure className="mt-10">
                <video
                  controls
                  playsInline
                  preload="none"
                  poster="/countersign-poster.jpg"
                  width={1920}
                  height={1080}
                  aria-label="Countersign in 85 seconds"
                  className="h-auto w-full rounded-lg border border-line"
                >
                  <source src="/countersign.mp4" type="video/mp4" />
                  <track kind="captions" src="/countersign.en.vtt" srcLang="en" label="English" />
                </video>
                <figcaption className="mt-3 text-sm text-muted">
                  Or watch a real run: 85 seconds, readable with the sound off.
                </figcaption>
              </figure>
            </Reveal>
          </div>
        </section>

        <section id="how" className="border-b border-line">
          <div className={`${wrap} py-28`}>
            <h2 className={h2}>How a coin gets in, and how it gets out.</h2>
            <Reveal delay={0.15}>
              <p className={lead}>
                Exchanges pool customer funds. Countersign holds the bulk of that pool: customers deposit straight into the
                vault, and it refills the hot wallet that pays them out, up to a daily limit. The wallet that sends has to accept W… addresses; for one that does not yet,
                receive at an M… address and sweep into the vault.
              </p>
            </Reveal>
            <ol className="mt-14 grid border-t border-line-2 md:grid-cols-3">
              {[
                ["The customer gets an address", "CAP‑84 folds a customer id into the vault’s address. No account to open, no reserve to fund.", "vault + id 1003 = W…", "text-faint"],
                ["The deposit is credited", "The transfer event names the customer, so the indexer knows whose balance to raise.", "transfer, to_muxed_id=1001", "text-accent"],
                ["Withdrawals need both keys", "The vault’s __check_auth verifies Ed25519 and ML‑DSA‑65 over the same payload, then checks the policy.", "ed25519 ok, ml_dsa_65 ok, policy ok", "text-green"],
              ].map(([t, b, code, color], i) => (
                <li key={t} className={`py-8 md:px-7 ${i === 0 ? "md:pl-0" : "border-line-2 md:border-l"} ${i === 2 ? "md:pr-0" : ""}`}>
                  <Reveal delay={i * 0.12}>
                    <div className="mb-6 rounded-lg border border-line bg-ink/70 px-3 py-4 md:flex md:min-h-[181px] md:items-center">
                      {[<AddressArt key="a" />, <DepositArt key="d" />, <ReleaseArt key="r" />][i]}
                    </div>
                    <p className="font-mono text-[13px] text-faint">Step {i + 1}</p>
                    <h3 className="mt-2.5 text-xl font-semibold tracking-[-0.02em]">{t}</h3>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-muted">{b}</p>
                    <p className={`mt-4 font-mono text-xs ${color}`}>{code}</p>
                  </Reveal>
                </li>
              ))}
            </ol>

            <div className="mt-24 grid gap-10 [&>*]:min-w-0 lg:grid-cols-[1fr_1.4fr]">
              <div>
                <h3 className="text-2xl font-semibold tracking-[-0.02em]">The price of the second key</h3>
                <Reveal delay={0.1}>
                  <p className="mt-2.5 max-w-[380px] text-[15px] leading-relaxed text-muted">
                    A post‑quantum signature is fifty times larger than Ed25519. Protocol 30 verifies it on chain anyway,
                    and the whole withdrawal still fits in one transaction.
                  </p>
                </Reveal>
              </div>
              <SizeBars sizes={SIZES} />
            </div>
          </div>
        </section>

        <section id="integrate" className="border-b border-line">
          <div className={`${wrap} grid gap-12 [&>*]:min-w-0 py-28 lg:grid-cols-[1fr_1.3fr]`}>
            <div className="min-w-0">
              <h2 className={h2}>Two signatures, one call.</h2>
              <Reveal delay={0.15}>
                <p className={lead}>The SDK builds the authorization, signs it with both keys and submits the transaction.</p>
                <p className="mt-7 inline-flex rounded-lg border border-line-2 bg-ink/70 px-3.5 py-2.5 font-mono text-[13px] text-soft">
                  npm install ./countersign/sdk
                </p>
                <p className="mt-3 font-mono text-xs text-faint">From a clone of the repo. The package is not on npm.</p>
                <p className="mt-9 max-w-[440px] text-[15px] leading-relaxed text-muted">
                  The two keys can live on different machines. The CLI writes the request to a file and each custodian
                  signs it with one key.
                </p>
                <pre className="mt-4 overflow-x-auto rounded-lg border border-line-2 bg-ink/70 px-3.5 py-3 font-mono text-[12.5px] leading-[1.8] text-soft">
                  {"countersign prepare <vault> --to G… --amount 2 \\\n  --payer G… --out req.json\n"}
                  <span className="text-faint">{"# custodian A\n"}</span>
                  {"countersign sign req.json --ed ed.key.json\n"}
                  <span className="text-faint">{"# custodian B\n"}</span>
                  {"countersign sign req.json --pq pq.key.json\n"}
                  {"countersign submit req.json"}
                </pre>
              </Reveal>
            </div>
            <Reveal delay={0.1} className="flex min-w-0 flex-col gap-5">
            <div className="overflow-hidden rounded-xl border border-line-2 bg-panel">
              <p className="border-b border-line-2 px-5 py-3.5 font-mono text-[13px] text-soft">withdraw.ts</p>
              <pre className="overflow-x-auto px-5 py-5 font-mono text-[13px] leading-[1.75] text-soft">
                <span className="text-faint">import</span> {"{ Vault, hybridSigner }"} <span className="text-faint">from</span>{" "}
                <span className="text-accent">&quot;countersign-vault-sdk&quot;</span>;{"\n\n"}
                <span className="text-faint">const</span> vault = Vault.connect({"{ contractId: VAULT_ID });\n\n"}
                <span className="text-faint">{"// customer 1003 deposits here"}</span>
                {"\nvault.depositAddress("}<span className="text-accent">1003n</span>{");\n\n"}
                <span className="text-faint">await</span> vault.withdraw({"{\n  to, amount: "}
                <span className="text-accent">20_000_000n</span>,{"\n  signer: hybridSigner(keys),\n  feePayer,\n});"}
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-line-2 px-5 py-3.5 font-mono text-xs">
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-md border border-[#5A2422] px-2 py-0.5 text-red">ed25519 only: rejected</span>
                  <span className="rounded-md border border-[#1F3A2C] px-2 py-0.5 text-green">both keys: released</span>
                </div>
                <span className="text-faint">4,692 B</span>
              </div>
            </div>
            <Replay />
            </Reveal>
          </div>
        </section>

        <section id="policy" className="border-b border-line">
          <div className={`${wrap} grid gap-12 [&>*]:min-w-0 py-28 lg:grid-cols-[1fr_1.3fr]`}>
            <div>
              <h2 className={h2}>Both keys are not enough on their own.</h2>
              <Reveal delay={0.15}>
                <p className={lead}>
                  A stolen pair of keys still meets the contract&apos;s rules. Money only goes to approved destinations,
                  within a daily limit, while the vault is open.
                </p>
                <ul className="mt-8 flex max-w-[480px] flex-col gap-4 text-[15px] leading-relaxed text-muted">
                  <li>
                    <span className="text-text">Loosening waits, tightening doesn&apos;t.</span> A new destination or a
                    higher limit applies after 24 hours. Removing one or cutting the limit is immediate.
                  </li>
                  <li>
                    <span className="text-text">A guardian can stop, never spend.</span> It freezes the vault and vetoes
                    pending changes during those 24 hours. Unfreezing waits 24 hours too. It needs both kinds of signature,
                    like the vault.
                  </li>
                  <li>
                    <span className="text-text">Lost keys are recoverable.</span> A recovery address proposes new keys;
                    they install after the delay. While the vault is frozen, stolen keys cannot stop them.
                  </li>
                </ul>
              </Reveal>
            </div>
            <Reveal delay={0.1}>
              <LivePolicy />
            </Reveal>
          </div>
        </section>

        <section id="evidence" className="border-b border-line">
          <div className={`${wrap} py-28`}>
            <div className="flex flex-wrap items-end justify-between gap-8">
              <div>
                <h2 className={h2}>Don’t trust the page. Check the ledger.</h2>
                <Reveal delay={0.15}>
                  <p className={lead}>
                    Each hash below opens on stellar.expert. A refusal has none: the public RPC simulated the call and it
                    was never submitted.
                  </p>
                </Reveal>
              </div>
              <Seal />
            </div>
            <div className="mt-10">
              <table className="w-full border-collapse max-md:block font-mono text-[13px]">
                <thead className="max-md:hidden">
                  <tr className="text-left text-xs text-faint">
                    {["What happened", "Amount", "Result", "Transaction"].map((h) => (
                      <th key={h} className="border-b border-line-2 py-2.5 pr-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-soft max-md:block">
                  {DEPOSITS.map((d) => (
                    <Row key={d.hash}>
                      <Td>Deposit, customer {d.customer}</Td>
                      <Td>{d.amount} XLM</Td>
                      <Td className="text-accent">credited by to_muxed_id</Td>
                      <Td>
                        <TxLink hash={d.hash} />
                      </Td>
                    </Row>
                  ))}
                  <Row>
                    <Td>Withdrawal, Ed25519 only</Td>
                    <Td>{HYBRID_WITHDRAWAL.amount} XLM</Td>
                    <Td className="text-red">rejected, InvalidAction</Td>
                    <Td className="text-faint">simulated, not sent</Td>
                  </Row>
                  <Row>
                    <Td>Withdrawal, both keys</Td>
                    <Td>{HYBRID_WITHDRAWAL.amount} XLM</Td>
                    <Td className="text-green">released</Td>
                    <Td>
                      <TxLink hash={HYBRID_WITHDRAWAL.hash} />
                    </Td>
                  </Row>
                  {REFUSALS.map((r) => (
                    <Row key={r.what}>
                      <Td>{r.what}</Td>
                      <Td>{r.amount ? `${r.amount} XLM` : null}</Td>
                      <Td className="text-red">rejected, {r.error}</Td>
                      <Td className="text-faint">simulated, not sent</Td>
                    </Row>
                  ))}
                  {ACTIONS.map((a) => (
                    <Row key={a.hash}>
                      <Td>{a.what}</Td>
                      <Td>{null}</Td>
                      <Td className={a.tone === "green" ? "text-green" : "text-accent"}>{a.result}</Td>
                      <Td>
                        <TxLink hash={a.hash} />
                      </Td>
                    </Row>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-5 font-mono text-xs break-all text-faint">
              Vault contract{" "}
              <a href={contractUrl(VAULT_ID)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                {VAULT_ID}
              </a>
            </p>
            <div className="mt-20 grid gap-10 [&>*]:min-w-0 lg:grid-cols-[1fr_1.6fr]">
              <div>
                <h3 className="text-[22px] font-semibold tracking-[-0.02em] text-text">The same contract on mainnet, with real XLM and USDC.</h3>
                <p className="mt-4 max-w-[420px] text-[15px] leading-relaxed text-muted">
                  Byte for byte the code on testnet, with a guardian and a recovery address that need both keys too.
                  Each refusal is set up so the token transfer itself would succeed: the destination exists and the
                  vault holds enough. Only the vault says no.
                </p>
                <p className="mt-4 max-w-[420px] font-mono text-xs leading-relaxed text-faint">
                  Fees paid: code upload {MAINNET.costs.upload} XLM (once), deploy {MAINNET.costs.deploy} XLM, a hybrid
                  withdrawal {MAINNET.costs.withdrawal} XLM.
                </p>
              </div>
              <div>
                <div>
                  <table className="w-full border-collapse max-md:block font-mono text-[13px]">
                    <tbody className="text-soft max-md:block">
                      {MAINNET.rows.map((r, i) => (
                        <Row key={i}>
                          <Td>{r.what}</Td>
                          <Td className="whitespace-nowrap">{"amount" in r ? r.amount : null}</Td>
                          <Td className={r.tone === "green" ? "text-green" : r.tone === "red" ? "text-red" : "text-accent"}>{r.result}</Td>
                          <Td className="whitespace-nowrap text-faint">
                            {"hash" in r ? (
                              <a href={mainnetTx(r.hash)} target="_blank" rel="noreferrer" className="text-soft underline decoration-line-2 underline-offset-4">
                                {short(r.hash)}
                              </a>
                            ) : (
                              "simulated, not sent"
                            )}
                          </Td>
                        </Row>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-4 font-mono text-xs break-all text-faint">
                  Mainnet vault{" "}
                  <a href={mainnetContract(MAINNET.vault)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                    {MAINNET.vault}
                  </a>
                </p>
                <p className="mt-3 font-mono text-xs leading-relaxed text-faint">
                  An earlier version runs in the{" "}
                  <a href={mainnetContract(MAINNET.v1.vault)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                    first mainnet vault
                  </a>
                  . There a 24 h delay ran to its end: a USDC limit{" "}
                  <a href={mainnetTx(MAINNET.v1.asked)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                    asked for on 22 December
                  </a>{" "}
                  let 0.5 USDC{" "}
                  <a href={mainnetTx(MAINNET.v1.released)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                    out on the 23rd
                  </a>
                  .
                </p>
              </div>
            </div>
            <div className="mt-20 grid gap-10 [&>*]:min-w-0 lg:grid-cols-[1fr_1.6fr]">
              <div>
                <h3 className="text-[22px] font-semibold tracking-[-0.02em] text-text">One contract, a ledger per customer.</h3>
                <p className="mt-4 max-w-[420px] text-[15px] leading-relaxed text-muted">
                  Every deposit event names the customer it belongs to. This table is rebuilt in your browser from the
                  asset contract&apos;s events on a public testnet node, with no backend and no database, and checked
                  against the balance the ledger holds.
                </p>
              </div>
              <Reveal delay={0.1}>
                <LiveLedger />
              </Reveal>
            </div>
          </div>
        </section>

        <section id="compare" className="border-b border-line">
          <div className={`${wrap} py-28`}>
            <h2 className={h2}>Why not wait?</h2>
            <Reveal delay={0.15}>
              <p className={lead}>
                Every account&apos;s public key is already on the ledger. The day a quantum computer can turn one into a
                private key, a wallet guarded only by Ed25519 is open. {" "}
                <a href="https://csrc.nist.gov/pubs/ir/8547/final" target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                  NIST
                </a>{" "}
                marks signatures like Ed25519 deprecated after 2030 and disallowed under its standards after 2035. Countersign
                keeps Ed25519 as well, in case the new scheme is the one that breaks.
              </p>
              <p className={`${lead} mt-4`}>
                Stellar plans post-quantum signers for ordinary accounts (
                <a href="https://stellar.org/quantum-readiness" target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
                  quantum readiness
                </a>
                ), and lists Crossmint, Utila and Volta Circuit as supporting post-quantum signatures already. Volta&apos;s
                version 2, on testnet, adds delays and vetoes by its owners. Requiring both signatures is not unique to
                Countersign. What it adds starts the day the keys are lost: its allowlist, daily limit and freeze still hold when both are in
                the wrong hands, and the 24-hour delay gives the guardian time to act.
              </p>
            </Reveal>
            <div>
              <div className="mt-10 max-lg:hidden">
                <table className="w-full border-collapse font-mono text-[13px]">
                  <thead>
                    <tr className="text-left text-xs text-faint">
                      {["", ...OPTIONS].map((h) => (
                        <th key={h} className={`border-b border-line-2 py-2.5 pr-3 font-medium ${h === "Countersign" ? "text-accent" : ""}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-soft">
                    {COMPARE.map(([what, ...cells]) => (
                      <tr key={what}>
                        <Td className="text-muted">{what}</Td>
                        {cells.map((c, i) => (
                          <Td key={i} className={verdict(c)}>
                            {c}
                          </Td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-10 border-t border-line-2 lg:hidden">
                {COMPARE.map(([what, ...cells]) => (
                  <div key={what} className="border-b border-line-2 py-5">
                    <h3 className="text-[15px] font-medium">{what}</h3>
                    <dl className="mt-3 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2 font-mono text-[13px] text-soft">
                      {OPTIONS.map((o, i) => (
                        <Fragment key={o}>
                          <dt className={o === "Countersign" ? "text-accent" : "text-faint"}>{o}</dt>
                          <dd className={verdict(cells[i])}>{cells[i]}</dd>
                        </Fragment>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
              <p className="mt-4 max-w-[760px] font-mono text-xs leading-relaxed text-faint">
                Countersign figures are fees charged on mainnet: {MAINNET.costs.withdrawal} XLM a withdrawal, a{" "}
                {MAINNET.costs.deploy} XLM deploy with its guardian and recovery accounts, and a {MAINNET.costs.upload} XLM code upload paid once per network.
                Refused withdrawals fail in simulation and cost nothing. The account that pays the fee still signs with
                Ed25519; it can pay fees but never move the vault&apos;s funds.
              </p>
            </div>
          </div>
        </section>

        <section>
          <div className={`${wrap} grid items-center gap-12 [&>*]:min-w-0 py-32 lg:grid-cols-[1.2fr_1fr]`}>
            <div>
              <h2 className={`${h2} max-w-[760px] text-[clamp(36px,4.6vw,56px)]`}>Move the reserves before the quantum computer arrives.</h2>
              <Reveal delay={0.15}>
                <ul className="mt-6 max-w-[560px] space-y-3 text-[15px] leading-relaxed text-muted">
                  <li>
                    <span className="text-text">Pilot beside the hot wallet.</span> One vault, that wallet as the only
                    destination, a small daily limit.
                  </li>
                  <li>
                    <span className="text-text">Keep your key setup.</span> Ed25519 stays where it is; the ML-DSA key goes
                    to a second signing service run by other people.
                  </li>
                  <li>
                    <span className="text-text">Any Stellar asset.</span> USDC and the rest through their asset contracts,
                    each with its own limit. {MAINNET.costs.withdrawal} XLM a withdrawal.
                  </li>
                </ul>
                <p className="mt-6 font-mono text-xs text-faint">Free on testnet. On mainnet, small amounts only until there is an audit.</p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <a href="https://github.com/DiegoPoveda01/countersign" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-medium text-ink">
                    Read the code
                  </a>
                  <a href="#evidence" className="inline-flex min-h-11 items-center rounded-lg border border-line-2 bg-ink/70 px-5 text-soft">
                    See the transactions
                  </a>
                </div>
              </Reveal>
            </div>
            <LockingDoor />
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className={`${wrap} flex flex-wrap justify-between gap-x-8 gap-y-4 py-7 font-mono text-xs text-faint`}>
          <span>Countersign, built for Stellar Hacks: Full Orbit (2026). MIT licence.</span>
          <span>Runs on Soroban, Protocol 30 (CAP‑84, CAP‑87).</span>
          <span>Testnet, and a small vault on mainnet. Not audited.</span>
        </div>
      </footer>
    </>
  );
}

const OPTIONS = ["Countersign", "Stellar multisig", "MPC wallet", "ML-DSA key alone", "Post-quantum signer on a Stellar account"];
const COMPARE = [
  ["A quantum computer derives the Ed25519 key", "yes, still safe", "no, funds move", "only if it signs with ML-DSA too", "yes, still safe", "yes, once live, if ML-DSA is required"],
  ["A flaw is found in ML-DSA", "yes, Ed25519 still needed", "yes, not used", "yes, not used", "no, funds move", "yes, if it also requires Ed25519"],
  ["One stolen key", "yes, both keys needed", "yes, below the threshold", "yes, one share", "no, funds move", "yes, below the threshold"],
  ["Allowlist, daily limit, 24 h delay", "yes, in the contract", "no, thresholds only", "off chain, enforced by the vendor", "no", "no, thresholds only"],
  ["A deposit address per customer", "yes, W… addresses (CAP-84)", "yes, M… addresses", "yes, M… addresses", "only if it uses CAP-84", "yes, M… addresses"],
  ["Available", "testnet, small amounts on mainnet, not audited", "today", "today", "a contract like this one", "planned, Q1 2027"],
  ["Fee per withdrawal", `${MAINNET.costs.withdrawal} XLM`, "0.00001 XLM", "0.00001 XLM plus the vendor", "a contract like this one", "to be announced"],
] as const;

const verdict = (c: string) => (c.startsWith("yes") ? "text-green" : c.startsWith("no") ? "text-red" : "");

/** A table row; on phones, two lines: what and amount, then result and transaction. */
function Row({ children }: { children: React.ReactNode }) {
  return <tr className="max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-4 max-md:gap-y-1.5 max-md:border-b max-md:border-line max-md:py-3.5 max-md:[&>td:nth-child(even)]:text-right">{children}</tr>;
}

function Td({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`md:border-b md:border-line md:py-3 md:pr-3 ${className}`}>{children}</td>;
}

function TxLink({ hash }: { hash: string }) {
  return (
    <a href={txUrl(hash)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
      {short(hash)}
    </a>
  );
}

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="9.5" fill="none" stroke="#4D8EFF" strokeWidth="1.5" />
      <circle cx="7.8" cy="10" r="2.2" fill="none" stroke="#4D8EFF" strokeWidth="1.2" />
      <circle cx="14.2" cy="10" r="2.2" fill="#4D8EFF" />
      <path d="M8.5 15h5" stroke="#4D8EFF" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
