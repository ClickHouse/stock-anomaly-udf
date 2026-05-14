"use client";

import { SidebarNavigationItem, type IconName } from "@clickhouse/click-ui";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  disabled?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Anomaly dashboard", icon: "warning" },
  { href: "/symbol", label: "Symbol drilldown", icon: "database" },
  { href: "/health", label: "Model drift", icon: "metrics" },
  { href: "/auctions", label: "Auction monitor", icon: "clock" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const qs = params.toString();

  return (
    <nav aria-label="Main navigation">
      {NAV_ITEMS.map((item) => {
        const selected =
          item.href === "/"
            ? pathname === "/"
            : pathname.startsWith(item.href);
        const href = qs ? `${item.href}?${qs}` : item.href;
        return (
          <SidebarNavigationItem
            key={item.href}
            icon={item.icon}
            label={item.label}
            selected={selected}
            disabled={item.disabled}
            onClick={() => !item.disabled && router.push(href)}
          />
        );
      })}
    </nav>
  );
}
