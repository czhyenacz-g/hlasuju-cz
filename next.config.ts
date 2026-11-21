import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Ankety na web se dřív jmenovaly „pro weby“ — staré odkazy (vložené
    // widgety, vyhledávače, e-maily) trvale přesměrovat.
    return [
      { source: "/pro-weby", destination: "/ankety", permanent: true },
      { source: "/pro-weby/vytvorit", destination: "/ankety/vytvorit", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        // Ochrana proti clickjackingu: do cizího iframe nejde vložit nic
        // kromě widgetu veřejné ankety (/embed/...), hlavně ne
        // moderátorská konzole.
        source: "/((?!embed/).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        // Widget smí vložit kterýkoli web — obsahuje jen veřejnou anketu,
        // žádné moderátorské ovládání ani token. Formuláře a <base> jen
        // na vlastní doménu, žádné pluginy (object-src).
        source: "/embed/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors *; form-action 'self'; base-uri 'self'; object-src 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
