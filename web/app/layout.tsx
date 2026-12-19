import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Strongroom: quantum-safe custody on Stellar",
  description:
    "One Soroban vault, a deposit address per customer (CAP-84), and withdrawals that need Ed25519 and ML-DSA-65 signatures (CAP-87).",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-svh bg-ink text-text">{children}</body>
    </html>
  );
}
