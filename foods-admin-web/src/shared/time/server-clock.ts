/** Server timestamp paired with the local receipt time of the same response. */
export type ServerClock={observedAt?:string;receivedAt?:number};

/** The device clock measures elapsed time; it does not decide the server's now. */
export function serverClockTime(clock:ServerClock|undefined,localNow=Date.now()){
  const base=Date.parse(clock?.observedAt??"");
  const received=clock?.receivedAt;
  return Number.isFinite(base)&&received!==undefined&&Number.isFinite(received)
    ?base+Math.max(0,localNow-received):localNow;
}
