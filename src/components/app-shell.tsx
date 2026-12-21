"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArchiveRestore,
  ClipboardCheck,
  ClipboardPlus,
  FileBarChart,
  Gauge,
  PackageOpen,
  Settings,
  FileUp,
  Users,
  UsersRound,
  Wrench,
  LogOut,
  WalletCards,
  Mail,
  LibraryBig,
  Files,
  CalendarDays,
  FlaskConical,
  Database,
  GraduationCap,
  ListOrdered,
  ReceiptEuro,
  NotebookPen,
  Calculator,
} from "lucide-react";
import { logoutAction } from "@/app/auth-actions";
import { BrandMark } from "@/components/brand-mark";
import type { Permission } from "@/lib/auth";
import { MUSIKSCHULE_MODULE } from "@/musikschule/config";
import { titleCase } from "@/lib/format";

const navigation = [
  { href: "/today", label: "Heute", icon: Gauge },
  { href: "/unterricht", label: "Unterricht", icon: GraduationCap, permissions: ["VIEW_PEOPLE"] as Permission[] }, // Musikschule
  { href: "/abrechnung", label: "Abrechnung", icon: ReceiptEuro, permissions: ["VIEW_FINANCIALS"] as Permission[] }, // Musikschule
  { href: "/warteliste", label: "Warteliste", icon: ListOrdered, permissions: ["VIEW_PEOPLE"] as Permission[] }, // Musikschule
  { href: "/bewertung", label: "Bewertung", icon: NotebookPen, permissions: ["VIEW_NOTES"] as Permission[] }, // Musikschule
  { href: "/steuer", label: "Steuer", icon: Calculator, permissions: ["VIEW_FINANCIALS"] as Permission[] }, // Musikschule
  { href: "/roster", label: "Personen", icon: Users, permissions: ["VIEW_PEOPLE"] as Permission[] },
  { href: "/groups", label: "Gruppen", icon: UsersRound, permissions: ["VIEW_GROUPS"] as Permission[] },
  { href: "/financials", label: "Finanzen", icon: WalletCards, permissions: ["VIEW_FINANCIALS"] as Permission[] },
  { href: "/communications", label: "E-Mail", icon: Mail, permissions: ["VIEW_COMMUNICATIONS"] as Permission[] },
  { href: "/library", label: "Notenbibliothek", icon: LibraryBig, permissions: ["VIEW_LIBRARY"] as Permission[] },
  { href: "/forms", label: "Formulare", icon: Files, permissions: ["VIEW_FORMS"] as Permission[] },
  { href: "/events", label: "Termine", icon: CalendarDays, permissions: ["VIEW_EVENTS"] as Permission[] },
  { href: "/assets", label: "Inventar", icon: PackageOpen, permissions: ["VIEW_INVENTORY"] as Permission[] },
  { href: "/checkout", label: "Verleih", icon: ClipboardPlus, permissions: ["MANAGE_ASSIGNMENTS"] as Permission[] },
  { href: "/checkin", label: "Rücknahme", icon: ClipboardCheck, permissions: ["MANAGE_ASSIGNMENTS"] as Permission[] },
  { href: "/repairs", label: "Reparaturen", icon: Wrench, permissions: ["VIEW_REPAIRS"] as Permission[] },
  { href: "/reports", label: "Berichte", icon: FileBarChart, permissions: ["VIEW_REPORTS"] as Permission[] },
];

const administration = [
  { href: "/stammdaten", label: "Stammdaten", icon: Database, permissions: ["VIEW_FINANCIALS", "MANAGE_SETTINGS"] as Permission[] }, // Musikschule
  { href: "/import", label: "Import", icon: FileUp, permissions: ["MANAGE_PEOPLE", "MANAGE_INVENTORY"] as Permission[] },
  { href: "/rollover", label: "Jahreswechsel", icon: ArchiveRestore, permissions: ["ROLLOVER"] as Permission[] },
  { href: "/settings", label: "Einstellungen", icon: Settings, permissions: ["MANAGE_SETTINGS", "MANAGE_USERS"] as Permission[] },
];

function NavLink({ href, label, icon: Icon }: { href: string; label: string; icon: typeof Gauge }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  const linkRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const link = linkRef.current;
    if (active && link?.parentElement?.classList.contains("mobile-nav")) link.scrollIntoView({ behavior: "instant", block: "nearest", inline: "center" });
  }, [active]);
  return (
    <Link ref={linkRef} className={active ? "nav-link active" : "nav-link"} href={href} aria-current={active ? "page" : undefined}>
      <Icon size={18} strokeWidth={1.8} />
      <span>{label}</span>
    </Link>
  );
}

export function AppShell({ children, programName, username, role, permissions, isDemo = false }: { children: React.ReactNode; programName: string; username: string; role: string; permissions: Permission[]; isDemo?: boolean }) {
  const allowedNavigation = navigation.filter((item) => !item.permissions || item.permissions.some((permission) => permissions.includes(permission)));
  const allowedAdministration = administration.filter((item) => (MUSIKSCHULE_MODULE.rollover || item.href !== "/rollover") && item.permissions.some((permission) => permissions.includes(permission)));
  const [canExitDemo, setCanExitDemo] = useState(false);
  const [exitingDemo, setExitingDemo] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCanExitDemo(isDemo && Boolean(window.bandosDesktop?.isDesktop));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isDemo]);

  async function exitDemo() {
    const bridge = window.bandosDesktop;
    if (!bridge) return;

    setExitingDemo(true);
    try {
      const result = await bridge.resetDemo();
      if (result.error) {
        window.alert(result.error);
        setExitingDemo(false);
        return;
      }
      if (result.canceled) setExitingDemo(false);
    } catch {
      window.alert("Der Demo-Reset konnte nicht vorbereitet werden. Es wurde nichts geändert.");
      setExitingDemo(false);
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><BrandMark size={30} reverse /></span>
          <div><strong>Mobile Musikschule</strong><small>{programName}</small></div>
        </div>
        <nav aria-label="Hauptnavigation">
          <div className="nav-group">{allowedNavigation.map((item) => <NavLink key={item.href} {...item} />)}</div>
          <p className="nav-label">Verwaltung</p>
          <div className="nav-group">{allowedAdministration.map((item) => <NavLink key={item.href} {...item} />)}</div>
        </nav>
        <div className="sidebar-footer">
          <span className="connection-dot" />
          <div><strong>{username}</strong><small>{titleCase(role)}</small></div>
          <form action={logoutAction}><button type="submit" aria-label="Abmelden" title="Abmelden"><LogOut size={16} /></button></form>
        </div>
      </aside>
      <div className="app-main">
        <header className="mobile-bar">
          <Link href="/today" className="mobile-brand"><BrandMark size={24} reverse /><span>Mobile Musikschule</span></Link>
          <span className="mobile-program">{programName}</span>
          <form action={logoutAction}><button type="submit" aria-label="Abmelden" title="Abmelden"><LogOut size={16} /></button></form>
        </header>
        {isDemo ? (
          <div className="demo-banner">
            <FlaskConical size={15} />
            <strong>Erfundene Demo</strong>
            <span>Keine echten Schülerdaten eingeben.</span>
            {canExitDemo ? (
              <button className="demo-exit-button" type="button" onClick={() => void exitDemo()} disabled={exitingDemo}>
                {exitingDemo ? "Neustart …" : "Mit eigener Musikschule starten"}
                <ArrowRight size={14} />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="mobile-nav" aria-label="Mobile Navigation">
          {allowedNavigation.map((item) => <NavLink key={item.href} {...item} />)}
        </div>
        {children}
      </div>
    </div>
  );
}
