import { useState, type FormEvent } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, Plus } from 'lucide-react'
import { useStore } from '../lib/session'
import { useCreateProduct, type NewProductInput, type NewVariantInput } from '../lib/queries'
import { CATEGORIES, GENDERS } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { Button, Field, Input, Select } from '../components/ui'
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
      toast.success(`${form.name} registrado`)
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
        <section className="rounded-lg border border-rule bg-plate p-4 space-y-4">
          <h2 className="font-semibold">Modelo</h2>
          <Field label="Nombre">
            <Input required maxLength={120} value={form.name} onChange={upd('name')} placeholder="Tenis Runner, Sandalia Playa…" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Marca"><Input value={form.brand} onChange={upd('brand')} placeholder="Opcional" /></Field>
            <Field label="Precio de venta">
              <Input required inputMode="decimal" type="number" step="0.01" min="0" value={form.price} onChange={upd('price')} placeholder="0.00" />
            </Field>
            <Field label="Tipo">
              <Select value={form.category} onChange={upd('category')}>
                <option value="">Sin tipo</option>
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
            <Field label="Para">
              <Select value={form.gender} onChange={upd('gender')}>
                <option value="">Sin definir</option>
                {GENDERS.map((g) => <option key={g}>{g}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Costo" hint="Lo que te costó cada par. No se muestra en el catálogo.">
            <Input inputMode="decimal" type="number" step="0.01" min="0" value={form.cost} onChange={upd('cost')} placeholder="Opcional" />
          </Field>
          <Field label="Descripción para el catálogo">
            <textarea value={form.description} onChange={upd('description')} rows={2} maxLength={400}
              className="w-full rounded-md border border-rule bg-plate px-3 py-2 focus:border-ink focus:outline-none" placeholder="Opcional: material, suela, ocasión" />
          </Field>
        </section>

        <div className="space-y-4">
          <h2 className="font-semibold">Colores</h2>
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

      <div className="sticky bottom-20 md:bottom-0 mt-6 px-4 md:px-8 py-3 bg-metal/95 backdrop-blur border-t border-rule">
        <Button type="submit" size="lg" className="w-full" loading={create.isPending}>
          {create.isPending ? step || 'Guardando…' : 'Guardar en inventario'}
        </Button>
      </div>
    </form>
  )
}
