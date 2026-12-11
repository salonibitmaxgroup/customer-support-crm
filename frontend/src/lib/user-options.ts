import type { CustomerStatus } from "@crm/contracts";

export interface UserStatusOption {
  value: CustomerStatus;
  label: string;
}

export const USER_STATUS_OPTIONS: UserStatusOption[] = [
  { value: "ACTIVE", label: "Active" },
  { value: "SUSPENDED", label: "Suspended" },
];

const STATUS_VALUES = USER_STATUS_OPTIONS.map((option) => option.value);

export function isUserStatus(value: string): value is CustomerStatus {
  return (STATUS_VALUES as string[]).includes(value);
}

export function userStatusLabel(status: CustomerStatus): string {
  return USER_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}
