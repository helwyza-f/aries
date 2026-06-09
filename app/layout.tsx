import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Aries AI Trader",
  description: "Autonomous thesis testing and demo execution for XAUUSD traders."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
