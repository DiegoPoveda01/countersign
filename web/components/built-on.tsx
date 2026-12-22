// "Built on" strip: the pieces of the stack Countersign uses.
const ITEMS = [
  "Stellar",
  "Soroban",
  "Protocol 30",
  "CAP-84 muxed addresses",
  "CAP-87 ML-DSA-65",
  "Ed25519",
  "Rust",
  "stellar.expert",
];

function Track({ hidden }: { hidden?: boolean }) {
  return (
    <ul className="marquee-track" aria-hidden={hidden || undefined}>
      {ITEMS.map((name) => (
        <li key={name} className="shrink-0 text-[15px] text-muted">
          {name}
        </li>
      ))}
    </ul>
  );
}

export function BuiltOn() {
  return (
    <div className="border-b border-line bg-ink/60 py-7 backdrop-blur-[2px]">
      <div className="mx-auto flex w-full max-w-[1180px] items-center gap-10 px-6 md:px-8">
        <span className="shrink-0 text-[15px] text-faint">Built on</span>
        <div className="marquee min-w-0 flex-1">
          <Track />
          <Track hidden />
        </div>
      </div>
    </div>
  );
}
