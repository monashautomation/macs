import { Toaster } from "@monashautomation/ui/sonner";
import type { Metadata } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: process.env.APP_NAME ?? "MACS",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-AU">
      <body>
        <Providers>{children}</Providers>
        {/* On phones, above the bottom menu instead of over it. */}
        <Toaster position="bottom-right" mobileOffset={{ bottom: 88 }} />
        {/* The Automation Dashboard's app switcher (<ma-app-switcher> in the top bar). */}
        <Script src="https://dash.monashautomation.com/embed/app-switcher.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
