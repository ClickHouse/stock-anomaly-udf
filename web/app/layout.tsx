import type { Metadata } from "next";
import "./globals.css";
import StyledComponentsRegistry from "../lib/registry";
import Providers from "./providers";
import AppShell from "./shell";

export const metadata: Metadata = {
  title: "Anomaly Viewer",
  description: "Visualize anomalous equity trades flagged by the autoencoder.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <StyledComponentsRegistry>
          <Providers>
            <AppShell>{children}</AppShell>
          </Providers>
        </StyledComponentsRegistry>
      </body>
    </html>
  );
}
