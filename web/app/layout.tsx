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
  metadataBase: new URL("https://countersign-vault.vercel.app"),
  title: "Countersign: quantum-safe custody on Stellar",
  description:
    "Steal both keys and you still can't rob it: Ed25519 and ML-DSA-65 signatures on every withdrawal, and limits the contract enforces.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-svh text-text">{children}</body>
    </html>
  );
}
