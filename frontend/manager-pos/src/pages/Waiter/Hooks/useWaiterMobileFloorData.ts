import { useMemo } from "react";

import {
  getWaiterFloorChairSearchText,
  matchesFloorFilter,
} from "../Config/WaiterMobileConfig";
import { getReadyKitchenItems } from "../Services/WaiterMobileApi";
import type {
  CustomerCallItem,
  FloorFilterTab,
  LiveTableStatusDto,
} from "../Types/waiterMobile.types";
import {
  useWaiterTabletFloorData,
  type UseWaiterTabletFloorDataParams,
} from "./useWaiterTabletFloorData";

export type UseWaiterMobileFloorDataParams = UseWaiterTabletFloorDataParams;

export function useWaiterMobileFloorData(params: UseWaiterMobileFloorDataParams) {
  const base = useWaiterTabletFloorData(params);

  const readyItemCount = useMemo(
    () =>
      base.readyTickets.reduce(
        (count, ticket) => count + getReadyKitchenItems(ticket).length,
        0,
      ),
    [base.readyTickets],
  );

  const callsByTableCode = useMemo(() => {
    const map = new Map<string, CustomerCallItem>();
    for (const call of base.customerCalls) {
      if (!map.has(call.tableCode)) map.set(call.tableCode, call);
    }
    return map;
  }, [base.customerCalls]);

  const countsByFilter = useMemo(() => {
    const counts: Record<FloorFilterTab, number> = {
      ALL: base.liveTables.length,
      FREE: 0,
      COOKING: 0,
      READY: 0,
      BILL_DUE: 0,
      VACATE_PENDING: 0,
      CALLS: 0,
    };
    for (const table of base.liveTables) {
      if (callsByTableCode.has(table.tableCode)) counts.CALLS += 1;
      if (table.floorState === "FREE") counts.FREE += 1;
      else if (table.floorState === "COOKING" || table.floorState === "OCCUPIED") {
        counts.COOKING += 1;
      } else if (table.floorState === "READY") counts.READY += 1;
      else if (table.floorState === "BILL_DUE") counts.BILL_DUE += 1;
      else if (table.floorState === "VACATE_PENDING") counts.VACATE_PENDING += 1;
    }
    return counts;
  }, [base.liveTables, callsByTableCode]);

  const filteredTables = useMemo(() => {
    const needle = params.searchQuery.trim().toLowerCase();
    const seenGroups = new Set<string>();
    const cards: LiveTableStatusDto[] = [];
    for (const table of base.liveTables) {
      const groupId = table.billGroupId;
      const groupCodes = table.billGroupChairCodes ?? [];
      let card = table;
      if (groupId && groupCodes.length > 1) {
        if (seenGroups.has(groupId)) continue;
        seenGroups.add(groupId);
        const groupMembers = base.liveTables.filter((member) => member.billGroupId === groupId);
        const firstOrder = groupMembers.find((member) => member.orderId);
        card = {
          ...table,
          floorState: table.billGroupFloorState ?? "FREE",
          orderId: firstOrder?.orderId ?? null,
          orderNumber: firstOrder?.orderNumber ?? null,
          orderSource: firstOrder?.orderSource ?? null,
          itemCount: table.billGroupItemCount ?? 0,
          grandTotal: table.billGroupGrandTotal ?? 0,
          balanceDue: table.billGroupBalanceDue ?? 0,
          tableLabel: `Merged bill ${groupId.slice(0, 8)}`,
        };
      }
      const hasCall = callsByTableCode.has(card.tableCode);
      if (!matchesFloorFilter(card.floorState, params.filterTab, hasCall)) continue;
      if (needle) {
        const searchValues = groupId && groupCodes.length > 1
          ? [...groupCodes, ...(card.billGroupWaiterNames ?? []), groupId]
          : [card.tableCode, getWaiterFloorChairSearchText(card.tableCode), card.tableLabel, card.orderNumber ?? ""];
        if (!searchValues.join(" ").toLowerCase().includes(needle)) continue;
      }
      cards.push(card);
    }
    return cards;
  }, [base.liveTables, callsByTableCode, params.filterTab, params.searchQuery]);

  return {
    ...base,
    readyItemCount,
    callsByTableCode,
    countsByFilter,
    filteredTables,
  };
}
