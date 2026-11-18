import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mi búsqueda de empleo",
    short_name: "Mi búsqueda",
    start_url: "/bandeja",
    display: "standalone",
    background_color: "#f6f5f1",
    theme_color: "#1f6feb",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
