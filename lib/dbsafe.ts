/**
 * Escribe en la base aunque falte alguna columna nueva (p. ej. antes de correr una migración):
 * quita la columna que Supabase no reconoce y reintenta. Así la búsqueda diaria nunca se cae por eso.
 */
export async function writeTolerant<T extends { error: { message: string } | null }>(
  row: Record<string, unknown>,
  op: (row: Record<string, unknown>) => PromiseLike<T>,
  onDrop?: (column: string) => void,
): Promise<T> {
  const r = { ...row };
  for (let i = 0; i < 40; i++) {
    const res = await op(r);
    const col = res.error?.message.match(/'([a-z_0-9]+)' column/)?.[1];
    if (!col || !(col in r)) return res;
    delete r[col];
    onDrop?.(col);
  }
  return op(r);
}
