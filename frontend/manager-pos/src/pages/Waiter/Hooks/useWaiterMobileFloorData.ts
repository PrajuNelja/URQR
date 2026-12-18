import { useMemo } from "react";

import {
  getWaiterFloorChairSearchText,
  matchesFloorFilter,
} from "../Config/WaiterMobileConfig";
import { getReadyKitchenItems } from "../Services/WaiterMobileApi";
import type {
  CustomerCallItem,
  FloorFilterTab,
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
    return base.liveTables.filter((table) => {
      const hasCall = callsByTableCode.has(table.tableCode);
      if (!matchesFloorFilter(table.floorState, params.filterTab, hasCall)) {
        return false;
      }
      if (needle) {
        const chairAliases = getWaiterFloorChairSearchText(table.tableCode);
        const hay =
          `${table.tableCode} ${chairAliases} ${table.tableLabel} ${table.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [base.liveTables, callsByTableCode, params.filterTab, params.searchQuery]);

  return {
    ...base,
    readyItemCount,
    callsByTableCode,
    countsByFilter,
    filteredTables,
  };
}
