/** Matriz aprobada de Reservas, compartida por operación y chat público. */
export const reservationStatus={
  pending:{label:"Pendiente",tone:"orange"},
  confirmed:{label:"Confirmada",tone:"blue"},
  seated:{label:"En mesa",tone:"sky"},
  attended:{label:"Asistió",tone:"green"},
  cancelled:{label:"Cancelada",tone:"red"},
  no_show:{label:"No asistió",tone:"gray"},
} as const;
