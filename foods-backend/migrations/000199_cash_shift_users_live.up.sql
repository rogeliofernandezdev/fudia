-- Asignar o retirar colaboradores del equipo de caja cambia `cashCollection`
-- en el contexto de sesión (`access`) y el turno activo en POS (`cash`).
-- Emitir `access` para el local notifica al colaborador y al cajero en vivo.
CREATE TRIGGER cash_shift_users_live AFTER INSERT OR UPDATE OR DELETE ON cash_shift_users
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('access', 'row');
