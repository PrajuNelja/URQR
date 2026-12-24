import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit2, UserMinus, UserPlus, Users, X } from "lucide-react";

import { Button } from "../../../../components/Buttons/Button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "../../../../components/ui/alert-dialog";
import { VirtualKeyboard } from "../../../../components/Keyboard/VirtualKeyboard";
import { PosLayoutContext } from "../../../../components/Layout/PosLayoutContext";
import {
  KITCHEN_STATIONS_QUERY_KEY,
  buildStationOptions,
  getKitchenStations,
} from "../../../../lib/kitchenStationsApi";
import {
  STAFF_LIST_KEY,
  STAFF_ROLES_KEY,
  createStaffRole,
  extractStaffApiErrorMessage,
  getStaff,
  getStaffRoles,
  setStaffStatus,
} from "../../../../lib/staffApi";
import { formatIstDate } from "../../Types/Orders";
import {
  KITCHEN_STATION_OPTIONS,
  type StaffUserDto,
} from "../../Types/staff";
import { StaffFormModal } from "./StaffFormModal";

type RoleFilter = "ALL" | "MANAGER" | "CASHIER" | "COOK" | "WAITER";

const ROLE_FILTER_TABS: ReadonlyArray<{ key: RoleFilter; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "MANAGER", label: "Manager" },
  { key: "CASHIER", label: "Cashier" },
  { key: "COOK", label: "Cook" },
  { key: "WAITER", label: "Waiter" },
];

const ROLE_SECTION_ORDER: ReadonlyArray<{ role: "MANAGER" | "COOK" | "WAITER" | "CASHIER"; title: string; testId: string }> = [
  { role: "MANAGER", title: "Managers", testId: "staff-section-manager" },
  { role: "COOK", title: "Cook", testId: "staff-section-cook" },
  { role: "WAITER", title: "Waiter", testId: "staff-section-waiter" },
  { role: "CASHIER", title: "Cashiers", testId: "staff-section-cashier" },
];

const ROLE_BADGE_CLASS: Record<string, string> = {
  MANAGER: "bg-[#5C3D26] text-[#FFFDF8] border-[#5C3D26]",
  CASHIER: "bg-[#FDF1E1] text-[#9A5513] border-[#EBD2B0]",
  COOK: "bg-[#EBF5EC] text-[#2F6B3B] border-[#C5E2C8]",
  WAITER: "bg-[#FAF3E6] text-[#5C3D26] border-[#D5C5AA]",
};

function getStaffInitials(username: string): string {
  const localPart = username.split("@")[0] ?? username;
  const parts = localPart
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatStationLabel(
  station: string | null | undefined,
  stationOptions: ReadonlyArray<{ value: string; label: string }> = KITCHEN_STATION_OPTIONS,
): string {
  if (!station || station === "ALL") return "All Stations";
  const found = stationOptions.find((opt) => opt.value === station);
  return found ? found.label : station;
}

export function StaffManagementPage() {
  const queryClient = useQueryClient();
  const layoutContext = useContext(PosLayoutContext);
  const setPageHeader = layoutContext?.setPageHeader;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUserDto | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchPlaceholder: "Search staff email or role...",
      searchAriaLabel: "Search staff by email or role",
      searchInputRef,
      isKeyboardOpen: keyboardOpen,
      onToggleKeyboard: () => setKeyboardOpen((open) => !open),
      onClearSearch: () => setSearchQuery(""),
      pathname: "/pos/staff",
    }),
    [searchQuery, keyboardOpen],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [setPageHeader, headerConfig]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && keyboardOpen) {
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [keyboardOpen]);

  const staffQuery = useQuery({
    queryKey: STAFF_LIST_KEY,
    queryFn: ({ signal }) => getStaff(signal),
  });

  const rolesQuery = useQuery({
    queryKey: STAFF_ROLES_KEY,
    queryFn: ({ signal }) => getStaffRoles(signal),
  });

  const stationsQuery = useQuery({
    queryKey: KITCHEN_STATIONS_QUERY_KEY,
    queryFn: ({ signal }) => getKitchenStations(signal),
    retry: false,
  });

  const stationOptions = useMemo(
    () => buildStationOptions(stationsQuery.data, KITCHEN_STATION_OPTIONS),
    [stationsQuery.data],
  );

  const ensuredRolesRef = useRef(false);
  useEffect(() => {
    if (!rolesQuery.isSuccess || ensuredRolesRef.current) return;
    const existingNames = new Set(
      rolesQuery.data.map((r) => r.name.toUpperCase()),
    );
    const missing = (["COOK", "WAITER"] as const).filter(
      (roleName) => !existingNames.has(roleName),
    );
    if (missing.length === 0) return;
    ensuredRolesRef.current = true;
    void Promise.all(missing.map((name) => createStaffRole(name)))
      .then(() => queryClient.invalidateQueries({ queryKey: STAFF_ROLES_KEY }))
      .catch(() => {
        ensuredRolesRef.current = false;
      });
  }, [rolesQuery.isSuccess, rolesQuery.data, queryClient]);

  const [pendingStatusUserId, setPendingStatusUserId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<StaffUserDto | null>(null);

  const statusMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      setStaffStatus(id, active),
    onMutate: async ({ id, active }) => {
      setPendingStatusUserId(id);
      await queryClient.cancelQueries({ queryKey: STAFF_LIST_KEY });
      const previous = queryClient.getQueryData<StaffUserDto[]>(STAFF_LIST_KEY);
      queryClient.setQueryData<StaffUserDto[]>(STAFF_LIST_KEY, (current) =>
        current?.map((user) =>
          user.id === id
            ? { ...user, status: active ? "ACTIVE" : "SUSPENDED" }
            : user,
        ),
      );
      return { previous };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<StaffUserDto[]>(STAFF_LIST_KEY, (current) =>
        current?.map((user) => (user.id === updated.id ? updated : user)),
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(STAFF_LIST_KEY, context.previous);
      }
      setFeedback({
        kind: "error",
        text: extractStaffApiErrorMessage(err, "Failed to update staff status."),
      });
    },
    onSettled: () => {
      setPendingStatusUserId(null);
    },
  });

  const staffList = useMemo(() => staffQuery.data ?? [], [staffQuery.data]);
  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);

  const countByRole = useMemo<Record<RoleFilter, number>>(() => {
    const counts: Record<RoleFilter, number> = {
      ALL: staffList.length,
      MANAGER: 0,
      CASHIER: 0,
      COOK: 0,
      WAITER: 0,
    };
    for (const user of staffList) {
      const normalized = user.role.toUpperCase() as RoleFilter;
      if (normalized in counts && normalized !== "ALL") {
        counts[normalized] += 1;
      }
    }
    return counts;
  }, [staffList]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffList.filter((user) => {
      if (roleFilter !== "ALL" && user.role.toUpperCase() !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        user.username.toLowerCase().includes(q) ||
        user.role.toLowerCase().includes(q)
      );
    });
  }, [staffList, roleFilter, searchQuery]);

  const filteredStaffBySection = useMemo(() => {
    return ROLE_SECTION_ORDER.map((section) => ({
      ...section,
      members: filteredStaff.filter(
        (member) => member.role.toUpperCase() === section.role,
      ),
    })).filter((section) => {
      if (roleFilter !== "ALL") {
        return section.role === roleFilter && section.members.length > 0;
      }
      if (section.role === "CASHIER") {
        return section.members.length > 0;
      }
      return true;
    });
  }, [filteredStaff, roleFilter]);

  return (
    <>
      <div
        data-testid="pos-staff-management-page"
        className="flex flex-col w-full min-w-0 max-w-full overflow-x-hidden px-6 py-5 gap-5 bg-[#F5EEE0] dark:bg-[#1B1511] text-[#3B2A1E] dark:text-[#F5EEE0] min-h-full"
      >
        {/* Manager Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#8B5E3C] mb-1">
              Team &amp; Access
            </p>
            <h1 className="text-[26px] font-bold text-[#3B2A1E] dark:text-[#F5EEE0] tracking-[-0.02em] leading-[1.2]">
              Staff Management
            </h1>
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="staff-add-btn"
            onClick={() => {
              setFeedback(null);
              setEditingUser(null);
              setModalOpen(true);
            }}
            leftIcon={<UserPlus size={16} aria-hidden="true" />}
            className="!h-10 !px-4 !rounded-[10px] !bg-[#5C3D26] hover:!bg-[#4A301E] !text-[13.5px] !font-semibold shrink-0"
          >
            Add Staff
          </Button>
        </div>

        {feedback && (
          <div
            role="status"
            data-testid="staff-feedback-banner"
            className={`rounded-xl border px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 ${
              feedback.kind === "success"
                ? "border-[#CBE3D1] bg-[#EEF7F0] text-[#2A7B46]"
                : "border-[#F2C9C6] bg-[#FDF1F0] text-[#B91C1C]"
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss message"
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Filter Pills + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
          <div
            role="tablist"
            aria-label="Filter staff by role"
            className="flex flex-wrap items-center gap-2"
          >
            {ROLE_FILTER_TABS.map((tab) => {
              const isActive = roleFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setRoleFilter(tab.key)}
                  className={`h-9 px-3.5 rounded-full border text-[13px] font-semibold tabular-nums inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isActive
                      ? "bg-[#5C3D26] border-[#5C3D26] text-[#FFFDF8]"
                      : "bg-[#FFFDF8] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#7A6A5A] dark:text-[#BFAEA0] hover:border-[#8B5E3C] hover:text-[#3B2A1E]"
                  }`}
                >
                  <span>
                    {tab.label} ({countByRole[tab.key]})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Staff Tables by Role (Manager, Cook, Waiter) */}
        {staffQuery.isPending ? (
          <section className="rounded-[14px] border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] shadow-[0_4px_16px_rgba(59,42,30,0.05)] overflow-hidden">
            <div className="p-6 space-y-3 animate-pulse" role="status">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-12 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C]"
                />
              ))}
            </div>
          </section>
        ) : staffQuery.isError ? (
          <section className="rounded-[14px] border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] shadow-[0_4px_16px_rgba(59,42,30,0.05)] overflow-hidden">
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-[#B91C1C]">
                {extractStaffApiErrorMessage(
                  staffQuery.error,
                  "Unable to load staff accounts.",
                )}
              </p>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void staffQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          </section>
        ) : filteredStaff.length === 0 ? (
          <section className="rounded-[14px] border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] shadow-[0_4px_16px_rgba(59,42,30,0.05)] overflow-hidden">
            <div className="p-10 text-center space-y-2">
              <Users
                size={28}
                className="mx-auto text-[#8A5634]"
                aria-hidden="true"
              />
              <p className="text-sm font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">
                No staff accounts match your filter.
              </p>
            </div>
          </section>
        ) : (
          <div className="flex flex-col gap-5">
            {filteredStaffBySection.map((section) => (
              <section
                key={section.role}
                data-testid={section.testId}
                aria-label={`${section.title} staff`}
                className="rounded-[14px] border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] shadow-[0_4px_16px_rgba(59,42,30,0.05)] overflow-hidden"
              >
                <div className="flex items-center justify-between gap-3 px-[20px] py-3 bg-[#FAF3E6]/75 dark:bg-[#2E241C]/75 border-b border-[#E4D8C3] dark:border-[#43352A]">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-[14px] font-bold tracking-[-0.01em] text-[#3B2A1E] dark:text-[#F5EEE0]">
                      {section.title}
                    </h2>
                    <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-2 rounded-full border border-[#D5C5AA] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] text-[11px] font-bold tabular-nums text-[#5C3D26] dark:text-[#F5EEE0]">
                      {section.members.length}
                    </span>
                  </div>
                </div>

                {section.members.length === 0 ? (
                  <div className="px-[20px] py-6 text-center text-xs font-medium text-[#7A6A5A] dark:text-[#BFAEA0]">
                    No {section.title.toLowerCase()} accounts found.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] table-fixed text-left border-collapse">
                      <thead>
                        <tr className="bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E4D8C3] dark:border-[#43352A] text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#7A6A5A] dark:text-[#BFAEA0]">
                          <th className="py-[13px] px-[20px] w-[28%]">Staff Email</th>
                          <th className="py-[13px] px-[20px] w-[14%]">Role</th>
                          <th className="py-[13px] px-[20px] w-[18%]">Kitchen Station</th>
                          <th className="py-[13px] px-[20px] w-[15%]">Status</th>
                          <th className="py-[13px] px-[20px] w-[14%]">Created</th>
                          <th className="py-[13px] px-[20px] w-[11%] text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4D8C3]/60 dark:divide-[#43352A] text-[13.5px]">
                        {section.members.map((member) => {
                          const roleKey = member.role.toUpperCase();
                          const isActive = member.status === "ACTIVE";
                          const isManagerRole = roleKey === "MANAGER";
                          const badgeClass =
                            ROLE_BADGE_CLASS[roleKey] ??
                            "bg-[#FAF3E6] text-[#5C3D26] border-[#D5C5AA]";

                          return (
                            <tr
                              key={member.id}
                              data-testid={`staff-row-${member.id}`}
                              className="hover:bg-[#FFFBF2] dark:hover:bg-[#2E241C]/60 transition-colors"
                            >
                              <td className="py-[14px] px-[20px] w-[28%]">
                                <div className="flex items-center gap-[11px] min-w-0">
                                  <span
                                    className="!w-[32px] !h-[32px] !min-w-[32px] !min-h-[32px] rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#D5C5AA] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] text-[11.5px] font-bold inline-flex items-center justify-center shrink-0 leading-none select-none"
                                    aria-hidden="true"
                                  >
                                    {getStaffInitials(member.username)}
                                  </span>
                                  <span
                                    title={member.username}
                                    className="font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] truncate"
                                  >
                                    {member.username}
                                  </span>
                                </div>
                              </td>
                              <td className="py-[14px] px-[20px] w-[14%]">
                                <span
                                  className={`inline-flex items-center px-2.5 py-[3px] rounded-full border text-[11px] font-bold tracking-[0.04em] uppercase whitespace-nowrap ${badgeClass}`}
                                >
                                  {member.role}
                                </span>
                              </td>
                              <td className="py-[14px] px-[20px] w-[18%] text-[13px] text-[#7A6A5A] dark:text-[#BFAEA0] whitespace-nowrap">
                                {roleKey === "COOK"
                                  ? formatStationLabel(member.kitchenStation, stationOptions)
                                  : "—"}
                              </td>
                              <td className="py-[14px] px-[20px] w-[15%]">
                                {isManagerRole ? (
                                  <span
                                    data-testid={`staff-status-badge-${member.id}`}
                                    title="Manager accounts cannot be suspended or activated here"
                                    className={`inline-flex !h-[26px] !min-h-[26px] w-[104px] items-center justify-center gap-1.5 !px-2.5 !py-0 rounded-full border text-xs font-semibold whitespace-nowrap ${
                                      isActive
                                        ? "bg-[#EBF5EC] text-[#2F6B3B] border-[#C5E2C8]"
                                        : "bg-[#F2ECE0] text-[#7A6A5A] border-[#D5C5AA]"
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{isActive ? "Active" : "Suspended"}</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    data-testid={`staff-status-btn-${member.id}`}
                                    disabled={pendingStatusUserId === member.id}
                                    onClick={() => {
                                      if (isActive) {
                                        setSuspendTarget(member);
                                        return;
                                      }
                                      statusMutation.mutate({
                                        id: member.id,
                                        active: true,
                                      });
                                    }}
                                    className={`inline-flex !h-[26px] !min-h-[26px] w-[104px] items-center justify-center gap-1.5 !px-2.5 !py-0 rounded-full border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors hover:opacity-85 disabled:opacity-50 ${
                                      isActive
                                        ? "bg-[#EBF5EC] text-[#2F6B3B] border-[#C5E2C8]"
                                        : "bg-[#F2ECE0] text-[#7A6A5A] border-[#D5C5AA]"
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{isActive ? "Active" : "Suspended"}</span>
                                  </button>
                                )}
                              </td>
                              <td className="py-[14px] px-[20px] w-[14%] text-[13px] text-[#7A6A5A] dark:text-[#BFAEA0] tabular-nums whitespace-nowrap">
                                {member.createdAt
                                  ? formatIstDate(member.createdAt)
                                  : "—"}
                              </td>
                              <td className="py-[14px] px-[20px] w-[11%] text-right">
                                {isManagerRole ? (
                                  <span className="text-xs font-medium text-[#A39587]">
                                    —
                                  </span>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    data-testid={`staff-edit-btn-${member.id}`}
                                    onClick={() => {
                                      setFeedback(null);
                                      setEditingUser(member);
                                      setModalOpen(true);
                                    }}
                                    leftIcon={<Edit2 size={13} aria-hidden="true" />}
                                    className="!h-[32px] !min-h-[32px] !px-[12px] !py-0 !rounded-[8px] !border !border-[#D5C5AA] dark:!border-[#43352A] !bg-[#FFFDF8] dark:!bg-[#251D17] !text-[12.5px] !font-semibold !text-[#3B2A1E] dark:!text-[#F5EEE0] hover:!bg-[#FAF3E6] hover:!border-[#8B5E3C] whitespace-nowrap"
                                  >
                                    Edit
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>

      {keyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Staff management touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchQuery((prev) => prev + key)}
            onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
            onClear={() => setSearchQuery("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}

      <StaffFormModal
        isOpen={modalOpen}
        editingUser={editingUser}
        roles={roles}
        stationOptions={stationOptions}
        onClose={() => {
          setModalOpen(false);
          setEditingUser(null);
        }}
        onSuccess={(msg) => setFeedback({ kind: "success", text: msg })}
      />

      <AlertDialog
        open={Boolean(suspendTarget)}
        onOpenChange={(open) => {
          if (!open) setSuspendTarget(null);
        }}
      >
        <AlertDialogContent className="max-w-[400px] p-6 rounded-2xl border border-[#E3D9CB] dark:border-[#43352A] shadow-2xl bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0]">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FFF1F1] dark:bg-[#361A1A] border-2 border-[#FEE2E2] dark:border-[#4A2020] text-[#B91C1C] dark:text-[#E55353] shadow-xs mb-4">
              <UserMinus size={28} strokeWidth={2.5} aria-hidden="true" />
            </div>

            <AlertDialogTitle className="text-xl font-bold tracking-tight text-[#3B2A1E] dark:text-[#F5EEE0]">
              Suspend {suspendTarget?.username}?
            </AlertDialogTitle>

            <AlertDialogDescription className="mt-2 text-sm leading-relaxed text-[#7A6A5A] dark:text-[#BFAEA0]">
              Are you sure you want to suspend this staff member? They will be unable to sign in or access POS until reactivated.
            </AlertDialogDescription>
          </div>

          <div className="mt-6 flex items-center justify-center gap-3 w-full">
            <AlertDialogCancel className="flex-1 h-11 px-4 rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-white dark:bg-[#2E241C] text-[#3B2A1E] dark:text-[#F5EEE0] font-semibold text-sm hover:bg-[#F5EEE0] dark:hover:bg-[#382A20] cursor-pointer shadow-xs transition-all">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-suspend-staff-btn"
              onClick={() => {
                if (!suspendTarget) return;
                const targetId = suspendTarget.id;
                setSuspendTarget(null);
                statusMutation.mutate({
                  id: targetId,
                  active: false,
                });
              }}
              className="flex-1 h-11 px-4 rounded-xl bg-[#B91C1C] dark:bg-[#E55353] hover:bg-[#991B1B] dark:hover:bg-[#C53030] text-white font-semibold text-sm cursor-pointer shadow-sm active:scale-98 transition-all"
            >
              Suspend
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default StaffManagementPage;
