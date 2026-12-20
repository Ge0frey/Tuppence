import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // One .env at the repo root serves the app and the scripts; Vite exposes only VITE_* names.
  envDir: "..",
  server: { port: 5173, strictPort: true },
  // The wallet kit loads on demand (F14); pre-bundling it keeps the dev server from reloading mid-use.
  optimizeDeps: { include: ["@creit.tech/stellar-wallets-kit/sdk", "@creit.tech/stellar-wallets-kit/modules/utils", "@creit.tech/stellar-wallets-kit/state"] },
  preview: { port: 4173, strictPort: true },
  build: { target: "es2022", sourcemap: true,
    // The Stellar SDK is most of the main chunk (about 225 kB gzipped); jsPDF loads on demand.
    chunkSizeWarningLimit: 1000 },
});
