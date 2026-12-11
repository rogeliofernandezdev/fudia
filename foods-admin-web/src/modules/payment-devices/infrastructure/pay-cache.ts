import type {QueryClient} from "@tanstack/react-query";
import {cacheConfirmedQuery,refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import type {PayNotification} from "../domain/types";

export function refreshConfirmedPayment(client:QueryClient,payment:PayNotification){
 const key=["pay-notification",payment.id];
 cacheConfirmedQuery(client,key,`/api/admin/pay-notifications/${encodeURIComponent(payment.id)}`,payment);
 return refreshQueriesAfterWrite(client,["pay-notification","pay-notifications","pay-pending-orders","pay-order-detail","pay-notice-feed","pos-order","pos-orders","order","orders","salon-floor","sales","sale-detail","cash-registers","cash-shift","cash-report","pos-cash-access","pay-collection-access","staff-notices","dashboard"].map(key=>[key]),[key]);
}
