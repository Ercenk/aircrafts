import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const apiProxyTarget = process.env.VITE_DEV_API_PROXY_TARGET ?? "http://readsb:8000";

const wikimediaSearchPath = (path: string): string => {
  const match = path.match(/^\/enrichment\/wikimedia\/(type|registration)\/(.+)$/);
  const query = decodeURIComponent(match?.[2] ?? "");
  const search = match?.[1] === "registration" ? `${query} aircraft` : query;
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: search,
    gsrnamespace: "6",
    gsrlimit: "5",
    prop: "imageinfo",
    iiprop: "url",
    iiurlwidth: "900",
    format: "json"
  });
  return `/w/api.php?${params.toString()}`;
};

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, "")
      },
      "/enrichment/hexdb": {
        target: "https://hexdb.io",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/enrichment\/hexdb/, "/api/v1/aircraft")
      },
      "/enrichment/adsbdb": {
        target: "https://api.adsbdb.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/enrichment\/adsbdb/, "/v0/aircraft")
      },
      "/enrichment/adsb-lol": {
        target: "https://api.adsb.lol",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: (path) => path.replace(/^\/enrichment\/adsb-lol/, "/v2/icao")
      },
      "/enrichment/planespotters/hex": {
        target: "https://api.planespotters.net",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: (path) => path.replace(/^\/enrichment\/planespotters\/hex/, "/pub/photos/hex")
      },
      "/enrichment/planespotters/reg": {
        target: "https://api.planespotters.net",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: (path) => path.replace(/^\/enrichment\/planespotters\/reg/, "/pub/photos/reg")
      },
      "/enrichment/wikimedia": {
        target: "https://commons.wikimedia.org",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: wikimediaSearchPath
      }
    }
  },
  preview: {
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, "")
      },
      "/enrichment/hexdb": {
        target: "https://hexdb.io",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/enrichment\/hexdb/, "/api/v1/aircraft")
      },
      "/enrichment/adsbdb": {
        target: "https://api.adsbdb.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/enrichment\/adsbdb/, "/v0/aircraft")
      },
      "/enrichment/adsb-lol": {
        target: "https://api.adsb.lol",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: (path) => path.replace(/^\/enrichment\/adsb-lol/, "/v2/icao")
      },
      "/enrichment/planespotters/hex": {
        target: "https://api.planespotters.net",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: (path) => path.replace(/^\/enrichment\/planespotters\/hex/, "/pub/photos/hex")
      },
      "/enrichment/planespotters/reg": {
        target: "https://api.planespotters.net",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: (path) => path.replace(/^\/enrichment\/planespotters\/reg/, "/pub/photos/reg")
      },
      "/enrichment/wikimedia": {
        target: "https://commons.wikimedia.org",
        changeOrigin: true,
        headers: {
          "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)"
        },
        rewrite: wikimediaSearchPath
      }
    }
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    globals: true,
    css: true
  }
});
