import { Activity, Building2, ClipboardList, LayoutDashboard, UsersRound } from "lucide-react";

export type PlatformAdminSection = "overview" | "hotels" | "groups" | "operations" | "audit";

export const platformAdminNavigation = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "hotels", label: "Hotels", icon: Building2 },
  { id: "groups", label: "Hotel groups", icon: UsersRound },
  { id: "operations", label: "Operations", icon: Activity },
  { id: "audit", label: "Audit log", icon: ClipboardList },
] satisfies Array<{ id: PlatformAdminSection; label: string; icon: typeof LayoutDashboard }>;
