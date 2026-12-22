import { ImageResponse } from "next/og";

export const alt = "Countersign: steal both keys, you still can't rob it";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0A0C10", color: "#ECEEF2", padding: 72 }}>
        <div style={{ display: "flex", fontSize: 34, color: "#4D8EFF" }}>Countersign</div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 96, letterSpacing: -4, lineHeight: 1.05 }}>
          <span>Steal both keys.</span>
          <span>You still can’t rob it.</span>
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#9BA0A9" }}>Quantum-safe custody on Stellar: Ed25519 + ML-DSA-65, and a policy the contract enforces.</div>
      </div>
    ),
    size,
  );
}
