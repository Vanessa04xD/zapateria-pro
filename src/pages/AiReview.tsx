import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useStore } from '../lib/session'
import { useAiReviewQueue, useInventory } from '../lib/queries'
import { codeLabel } from '../lib/format'
import { AiPhotoReview } from '../components/AiPhotoReview'
import { EmptyState, PageLoader, Segmented } from '../components/ui'

/** Fotos de catálogo con IA: por revisar y sin generar. */
export default function AiReview() {
  const store = useStore()
  const queue = useAiReviewQueue(store.id)
  const inv = useInventory(store.id)
  const [tab, setTab] = useState<'review' | 'none'>('review')

  const byVariant = useMemo(() => new Map((inv.data ?? []).map((i) => [i.variant_id, i])), [inv.data])
  const photos = queue.data ?? []
  const toReview = photos.filter((p) => p.ai_status !== 'none')
  const notYet = photos.filter((p) => p.ai_status === 'none' && p.is_primary)
  const list = tab === 'review' ? toReview : notYet

  if (queue.isLoading || inv.isLoading) return <PageLoader />

  return (
    <div className="max-w-2xl mx-auto pb-28">
      <header className="px-5 pt-5 pb-3 flex items-center gap-2">
        <Link to="/inventario" className="grid size-10 place-items-center rounded-full bg-plate shadow-soft" aria-label="Volver al inventario"><ArrowLeft className="size-5" /></Link>
        <div>
          <h1 className="text-2xl font-bold leading-tight">Fotos de catálogo</h1>
          <p className="text-sm text-graphite">Revisa las fotos hechas con IA antes de que salgan en el catálogo</p>
        </div>
      </header>

      <div className="px-5">
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'review', label: `Por revisar (${toReview.length})` },
          { value: 'none', label: `Sin generar (${notYet.length})` },
        ]} />
      </div>

      <div className="px-5 mt-4 space-y-4">
        {list.length === 0 && (
          <EmptyState
            title={tab === 'review' ? 'Nada por revisar' : 'Todas tienen foto de catálogo'}
            body={tab === 'review' ? 'Cuando la IA termine una foto, aparece aquí para que la revises.' : 'Las fotos que guardes aparecen aquí para generarlas con IA cuando quieras.'}
          />
        )}
        {list.map((p) => {
          const item = byVariant.get(p.variant_id)
          return (
            <div key={p.id} className="card p-4">
              <Link to={`/inventario/${p.variant_id}`} className="flex items-center gap-2 mb-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-bold truncate">{item ? `${codeLabel(item.code)} · ${item.name}` : 'Producto'}</span>
                  {item && <span className="block text-sm text-graphite">Color {item.color_name}</span>}
                </span>
                <ChevronRight className="size-5 text-graphite" />
              </Link>
              <AiPhotoReview photo={p} storeId={store.id} compact category={item?.category} color={item?.color_name} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
