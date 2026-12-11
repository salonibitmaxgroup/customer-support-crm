import { ROLE_LABELS, type UserRole } from "@/lib/types";

const TONES: Record<UserRole, string> = {
  SUPER_ADMIN: "purple",
  ADMIN: "blue",
  AGENT: "green",
  CUSTOMER: "neutral",
};

export function RoleBadge({ role }: { role: UserRole }) {
  return <span className={`badge badge--${TONES[role]}`}>{ROLE_LABELS[role]}</span>;
}