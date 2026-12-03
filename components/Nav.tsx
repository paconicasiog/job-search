"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/bandeja", label: "Bandeja" },
  { href: "/seguimiento", label: "Seguimiento" },
  { href: "/agregar", label: "Agregar" },
  { href: "/importar", label: "Importar" },
  { href: "/analisis", label: "Análisis" },
  { href: "/cvs", label: "CVs" },
  { href: "/busqueda", label: "Búsqueda" },
];

export function Nav({ inboxCount }: { inboxCount?: number }) {
  const path = usePathname();
  return (
    <nav className="nav">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={path.startsWith(l.href) ? "on" : ""}>
          {l.label}
          {l.href === "/bandeja" && inboxCount ? ` (${inboxCount})` : ""}
        </Link>
      ))}
    </nav>
  );
}
