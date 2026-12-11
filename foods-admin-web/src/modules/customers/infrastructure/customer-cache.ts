import type {QueryClient} from "@tanstack/react-query";
import {cacheConfirmedQuery} from "@/shared/live/confirmed-queries";
import type {Customer} from "../domain/types";

export function cacheConfirmedCustomer(client:QueryClient,customer:Customer){
 cacheConfirmedQuery(client,["customer",customer.id],`/api/admin/customers/${customer.id}`,customer);
}
