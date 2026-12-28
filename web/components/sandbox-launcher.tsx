"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

// The sandbox pulls in the Stellar SDK and ML-DSA, so it is fetched only when
// someone opens it. A failure there stays inside this box.
const failed = { default: () => <p className="font-mono text-sm text-red">The sandbox did not load. Reload the page to try again.</p> };
const Sandbox = dynamic(() => import("./sandbox").catch(() => failed), {
  ssr: false,
  loading: () => <p className="font-mono text-sm text-faint">Loading the signer and the Stellar SDK…</p>,
});

export function SandboxLauncher() {
  const [open, setOpen] = useState(false);
  if (open) return <Sandbox />;
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-medium text-ink"
    >
      Make a vault and rob it
    </button>
  );
}
