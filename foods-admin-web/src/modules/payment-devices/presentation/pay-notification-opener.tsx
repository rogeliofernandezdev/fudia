"use client";
import {PayNotificationDetail} from "./pay-notification-detail";

/** All entry points share one live query for this payment. */
export function PayNotificationOpener({id,onClose}:{id:string|null;onClose:()=>void}){
 return <PayNotificationDetail notificationId={id} mode="associate" onClose={onClose} onDone={onClose}/>;
}
