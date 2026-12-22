import { useState, type FormEvent } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, Plus } from 'lucide-react'
import { useStore } from '../lib/session'
import { useCreateProduct, type NewProductInput, type NewVariantInput } from '../lib/queries'
import { CATEGORIES, GENDERS, displayName, sortSizes } from '../lib/format'
import { ColorDot } from '../components/ui'
import { errorMessage } from '../lib/supabase'
import { Button, Field, Input } from '../components/ui'
import { VariantEditor, emptyVariant, validateVariant } from '../components/VariantEditor'

export default function NewProduct() {
  const store = useStore()
  const nav = useNavigate()
  const create = useCreateProduct(store.id)
  const [step, setStep] = useState('')
  const [form, setForm] = useState({ name: '', brand: '', category: '', gender: '', price: '', cost: '', description: '' })
  const [variants, setVariants] = useState<NewVariantInput[]>([emptyVariant()])

  const upd = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!form.category) return toast.error('Elige el tipo de zapato')
    const price = parseFloat(form.price)
    if (Number.isNaN(price) || price < 0) return toast.error('Revisa el precio')
    const names = variants.map((v) => v.color_name.trim().toLowerCase())
    if (new Set(names).size !== names.length) return toast.error('Hay dos colores con el mismo nombre')
    for (const v of variants) {
      const err = validateVariant(v)
      if (err) return toast.error(err)
    }
    const input: NewProductInput = {
      ...form,
      price,
      cost: form.cost ? parseFloat(form.cost) : null,
      variants,
    }
    try {
      const { variantIds } = await create.mutateAsync({ input, onStep: setStep })
      toast.success(`${displayName(form)} registrado`)
      nav(`/inventario/${variantIds[0]}`, { replace: true })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setStep('')
    }
  }

  return (
    <form onSubmit={submit} className="max-w-2xl mx-auto">
      <header className="px-4 md:px-8 pt-5 pb-3 flex items-center gap-2">
        <Link to="/inventario" className="p-2 -ml-2 rounded-md hover:bg-ink/5" aria-label="Volver al inventario"><ArrowLeft className="size-5" /></Link>
        <h1 className="text-2xl font-bold">Registrar zapato</h1>
      </header>

      <div className="px-4 md:px-8 space-y-6">
        <section className="card p-4 space-y-4">
          <h2 className="font-bold text-lg">Modelo</h2>
          <div>
            <span className="block text-sm font-semibold mb-2 text-ink/80">Tipo</span>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" onClick={() => setForm((f) => ({ ...f, category: c }))} aria-pressed={form.category === c}
                  className={`h-10 rounded-full px-4 text-sm font-semibold ${form.category === c ? 'bg-ink text-white' : 'bg-mist text-ink/80'}`}>{c}</button>
              ))}
            </div>
          </div>
          <div>
            <span className="block text-sm font-semibold mb-2 text-ink/80">Para</span>
            <div className="flex flex-wrap gap-2">
              {GENDERS.map((g) => (
                <button key={g} type="button" onClick={() => setForm((f) => ({ ...f, gender: f.gender === g ? '' : g }))} aria-pressed={form.gender === g}
                  className={`h-10 rounded-full px-4 text-sm font-semibold ${form.gender === g ? 'bg-ink text-white' : 'bg-mist text-ink/80'}`}>{g}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Marca"><Input value={form.brand} onChange={upd('brand')} placeholder="Opcional" /></Field>
            <Field label="Precio de venta">
              <Input required inputMode="decimal" type="number" step="0.01" min="0" value={form.price} onChange={upd('price')} placeholder="0.00" />
            </Field>
          </div>
          <div className="rounded-md bg-lavender/60 p-4">
            <p className="text-sm text-ink/60 font-medium">Así se va a llamar en la app</p>
            <p className="text-lg font-bold mt-0.5">{form.category ? displayName(form) : 'Elige el tipo de zapato'}</p>
            <p className="text-xs text-ink/60 mt-1">Con un código único (#0001, #0002…) que se asigna al guardar.</p>
          </div>
          <Field label="Nombre propio (opcional)" hint="Solo si quieres un nombre distinto, por ejemplo el que usa el proveedor.">
            <Input maxLength={120} value={form.name} onChange={upd('name')} placeholder="Opcional" />
          </Field>
          <Field label="Costo" hint="Lo que te costó cada par. No se muestra en el catálogo.">
            <Input inputMode="decimal" type="number" step="0.01" min="0" value={form.cost} onChange={upd('cost')} placeholder="Opcional" />
          </Field>
          <Field label="Descripción para el catálogo">
            <textarea value={form.description} onChange={upd('description')} rows={2} maxLength={400}
              className="w-full card px-3 py-2 focus:border-ink focus:outline-none" placeholder="Opcional: material, suela, ocasión" />
          </Field>
        </section>

        <div className="space-y-4">
          <div>
            <h2 className="font-bold text-lg">Colores y tallas</h2>
            <p className="text-sm text-graphite">Agrega cada color que tengas de este modelo, con sus fotos y los pares de cada talla en ese color.</p>
          </div>
          {variants.map((v, i) => (
            <VariantEditor
              key={i}
              index={i}
              value={v}
              onChange={(nv) => setVariants((vs) => vs.map((x, j) => (j === i ? nv : x)))}
              onRemove={variants.length > 1 ? () => setVariants((vs) => vs.filter((_, j) => j !== i)) : undefined}
            />
          ))}
          <Button type="button" variant="secondary" className="w-full" onClick={() => setVariants((vs) => [...vs, { ...emptyVariant(), stock: Object.fromEntries(Object.keys(vs[vs.length - 1].stock).map((s) => [s, 0])) }])}>
            <Plus className="size-5" /> Agregar otro color
          </Button>
        </div>
      </div>

      <ColorSizeSummary variants={variants} />

      <div className="sticky bottom-24 md:bottom-4 mt-6 mx-4 md:mx-8 p-2 card">
        <Button type="submit" size="lg" className="w-full" loading={create.isPending}>
          {create.isPending ? step || 'Guardando…' : 'Guardar en inventario'}
        </Button>
      </div>
    </form>
  )
}

/** Resumen de lo que se va a guardar: una fila por color con sus tallas. */
function ColorSizeSummary({ variants }: { variants: NewVariantInput[] }) {
  const rows = variants.filter((v) => v.color_name.trim())
  if (!rows.length) return null
  return (
    <section className="card mx-4 md:mx-8 mt-6 p-5">
      <h2 className="font-bold text-lg mb-3">Resumen</h2>
      <ul className="space-y-3">
        {rows.map((v, i) => {
          const sizes = sortSizes(Object.keys(v.stock)).filter((s) => v.stock[s] > 0)
          const pairs = sizes.reduce((t, s) => t + v.stock[s], 0)
          return (
            <li key={i} className="flex items-start gap-3">
              <ColorDot hex={v.color_hex} className="size-7 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold">{v.color_name}</span>
                  <span className="text-sm text-graphite">{pairs} {pairs === 1 ? 'par' : 'pares'} · {v.photos.length} {v.photos.length === 1 ? 'foto' : 'fotos'}</span>
                </div>
                {sizes.length ? (
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {sizes.map((s) => <span key={s} className="inline-flex h-7 items-center rounded-full bg-mist px-2.5 text-sm font-bold tabular-nums">{s}<span className="ml-1 text-graphite font-semibold">×{v.stock[s]}</span></span>)}
                  </div>
                ) : <p className="text-sm text-signal mt-1">Sin pares todavía</p>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
