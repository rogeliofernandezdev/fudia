/** Opciones del canal Firestore compartido por las pantallas. */
export type LiveChannelOptions={
 events:Record<string,(data:string)=>void>;
 terminal?:readonly string[];
 onConnected:(connected:boolean)=>void;
};
