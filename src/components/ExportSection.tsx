import { useState } from 'react'
import { toast } from 'sonner'
import { Download, FileSpreadsheet } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { supabase, errorMessage } from '../lib/supabase'
import { exportExcel } from '../lib/export'
import { Button, Segmented } from './ui'

type Period = 'month' | 'last' | 'all'

function bounds(p: Period): [string, string, string] {
  const now = new Date()
  const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  if (p === 'all') return [new Date(2000, 0, 1).toISOString(), new Date(now.getTime() + 864e5).toISOString(), 'todo']
  const y = now.getFullYear(), m = now.getMonth() - (p === 'last' ? 1 : 0)
  const from = new Date(y, m, 1), to = new Date(y, m + 1, 1)
  return [from.toISOString(), to.toISOString(), `${months[from.getMonth()]} ${from.getFullYear()}`]
}

/** Exportar a Excel y respaldos semanales. Solo dueña. */
export function ExportSection({ storeId, storeName }: { storeId: string; storeName: string }) {
  const [period, setPeriod] = useState<Period>('month')
  const [busy, setBusy] = useState(false)

  const backups = useQuery({
    queryKey: ['backups', storeId],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('backups').list(storeId, { limit: 10, sortBy: { column: 'name', order: 'desc' } })
      if (error) throw error
      return (data ?? []).filter((f) => f.name.endsWith('.json.gz'))
    },
  })

  const run = async () => {
    setBusy(true)
    try {
      const [from, to, label] = bounds(period)
      const r = await exportExcel(storeId, storeName, from, to, label)
      toast.success(`Excel listo: ${r.products} productos y ${r.sales} ventas`)
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  const download = async (name: string) => {
    const { data, error } = await supabase.storage.from('backups').createSignedUrl(`${storeId}/${name}`, 60, { download: true })
    if (error) return toast.error(errorMessage(error))
    location.href = data.signedUrl
  }

  return (
    <section className="card p-4">
      <h2 className="font-semibold">Exportar y respaldo</h2>
      <p className="text-sm text-graphite mt-1">Un Excel con tu inventario por talla, las ventas línea por línea, devoluciones y cierres de caja.</p>
      <Segmented className="mt-3" value={period} onChange={setPeriod} options={[
        { value: 'month', label: 'Este mes' }, { value: 'last', label: 'Mes pasado' }, { value: 'all', label: 'Todo' },
      ]} />
      <Button className="mt-3" variant="secondary" loading={busy} onClick={run}><FileSpreadsheet className="size-4" /> Descargar Excel</Button>

      <div className="mt-4 pt-4 border-t border-rule">
        <p className="text-sm"><span className="font-semibold">Respaldo automático:</span> <span className="text-graphite">cada domingo en la noche se guarda una copia completa de los datos de tu tienda (se conservan las últimas 8).</span></p>
        {backups.data && backups.data.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {backups.data.slice(0, 3).map((f) => (
              <li key={f.name} className="flex items-center justify-between text-sm">
                <span>{new Date(f.name.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-SV', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                <button onClick={() => download(f.name)} className="flex items-center gap-1 font-semibold text-cobalt"><Download className="size-4" /> Descargar</button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-graphite mt-1">El primero se hace este domingo.</p>}
      </div>
    </section>
  )
}
