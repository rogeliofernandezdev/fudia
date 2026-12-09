import {CashPage} from "@/modules/operations";
export default async function Page({searchParams}:{searchParams:Promise<{tab?:string}>}){
 const {tab}=await searchParams;
 const initialTab=tab==="payments"||tab==="history"||tab==="expenses"||tab==="outflows"?tab:"registers";
 return <CashPage key={initialTab} initialTab={initialTab}/>;
}
