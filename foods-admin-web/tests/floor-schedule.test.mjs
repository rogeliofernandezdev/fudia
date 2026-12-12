import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
test("Salón y Asistencias no programan lecturas HTTP por horario",()=>{
 const salon=read("../src/modules/operations/salon/presentation/salon-manager.tsx");
 const attendance=read("../src/modules/attendance/presentation/attendance-page.tsx");
 assert.doesNotMatch(salon,/useFloorSchedule/);
 assert.doesNotMatch(attendance,/setTimeout|setInterval/);
 assert.match(salon,/meta:\{live:\["orders","kitchen","payments","salon","reservations"\]/);
 assert.match(attendance,/meta:\{live:\["attendance"\]/);
 const tasks=read("../../foods-backend/cmd/api/reservation_tasks.go");
 assert.match(tasks,/EnqueueAt/);
 const projector=read("../../foods-backend/internal/platform/livestate/projector.go");
 assert.match(projector,/nextAttendanceChange/);
});
