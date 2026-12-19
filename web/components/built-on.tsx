/*
  "Built on" strip. Marks are drawn here as plain glyphs, not copies of anyone's logo:
  each one names a piece of the stack Countersign actually uses.
*/
const ITEMS: { name: string; glyph: React.ReactNode }[] = [
  { name: "Stellar", glyph: <circle cx="9" cy="9" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
  { name: "Soroban", glyph: <path d="M3 13 L9 4 L15 13 Z" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
  { name: "Protocol 30", glyph: <path d="M3 9h12M9 3v12" stroke="currentColor" strokeWidth="1.4" /> },
  {
    name: "CAP-84 muxed addresses",
    glyph: <path d="M3 5h12M3 9h8M3 13h12" stroke="currentColor" strokeWidth="1.4" />,
  },
  {
    name: "CAP-87 ML-DSA-65",
    glyph: (
      <g fill="currentColor">
        {[4, 9, 14].flatMap((x) => [4, 9, 14].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" />))}
      </g>
    ),
  },
  { name: "Ed25519", glyph: <path d="M9 2.5 a6.5 6.5 0 1 0 0.01 0 M9 2.5 v6.5" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
  { name: "Rust", glyph: <path d="M5 4l-3 5 3 5M13 4l3 5-3 5" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
  { name: "stellar.expert", glyph: <path d="M3 14 L7 8 L10 11 L15 4" fill="none" stroke="currentColor" strokeWidth="1.4" /> },
];

function Track({ hidden }: { hidden?: boolean }) {
  return (
    <ul className="marquee-track" aria-hidden={hidden || undefined}>
      {ITEMS.map((it) => (
        <li key={it.name} className="flex shrink-0 items-center gap-2.5 text-[15px] text-muted">
          <svg width="18" height="18" viewBox="0 0 18 18" className="text-accent" aria-hidden="true">
            {it.glyph}
          </svg>
          {it.name}
        </li>
      ))}
    </ul>
  );
}

export function BuiltOn() {
  return (
    <div className="border-b border-line bg-ink/60 py-7 backdrop-blur-[2px]">
      <div className="mx-auto flex w-full max-w-[1180px] items-center gap-10 px-6 md:px-8">
        <span className="shrink-0 font-mono text-[12px] tracking-[0.1em] text-faint">BUILT ON</span>
        <div className="marquee min-w-0 flex-1">
          <Track />
          <Track hidden />
        </div>
      </div>
    </div>
  );
}
