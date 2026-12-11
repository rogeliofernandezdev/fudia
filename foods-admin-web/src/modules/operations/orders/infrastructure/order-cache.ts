import type {QueryClient} from "@tanstack/react-query";
import {cacheConfirmedQuery} from "@/shared/live/confirmed-queries";
import type {Order} from "../domain/types";

/** Use the confirmed write response immediately, including on memory refetches.
 * Cancel an older read before storing it so that read cannot restore old items. */
export function cacheConfirmedOrder(client:QueryClient,order:Order){
 cacheConfirmedQuery(client,["order",order.id],`/api/admin/orders/${order.id}`,order);
}
