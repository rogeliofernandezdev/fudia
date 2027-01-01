import type {NextRequest} from "next/server";

// Cloud Run's Google Front End appends the immediate client to X-Forwarded-For.
// The backend only trusts this header with the server-side proxy key.
export function clientAddressHeaders(request:NextRequest):Record<string,string>{
  const key=process.env.FOODS_PROXY_CLIENT_IP_KEY?.trim();
  const hops=(request.headers.get("x-forwarded-for")??"").split(",").map(value=>value.trim()).filter(Boolean);
  const address=hops.at(-1);
  if(!key||key.length<32||!address||address.length>64)return {};
  return {"X-Fudia-Client-IP":address,"X-Fudia-Proxy-Key":key};
}
