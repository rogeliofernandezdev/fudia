import type {QueryClient} from "@tanstack/react-query";
import {cacheConfirmedQuery} from "@/shared/live/confirmed-queries";
import type {CashShift} from "../domain/types";

export function cacheConfirmedCashShift(client:QueryClient,scope:readonly (string|undefined)[],shift:CashShift){
 cacheConfirmedQuery(client,["cash-shift",...scope,shift.id],`/api/admin/cash-shifts/${shift.id}`,shift);
}
