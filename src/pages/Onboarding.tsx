import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { supabase, errorMessage } from '../lib/supabase'
import { useSession } from '../lib/session'
import { slugify } from '../lib/format'
import { Button, Field, Input } from '../components/ui'

export default function Onboarding() {
  const { refreshMemberships, setCurrentStore, signOut, session } = useSession()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [whatsapp, setWhatsapp] = useState('')
  const [busy, setBusy] = useState(false)

  const effectiveSlug = slugTouched ? slug : slugify(name)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc('create_store', { p_name: name, p_slug: effectiveSlug, p_whatsapp: whatsapp || null })
      if (error) throw error
      await refreshMemberships()
      setCurrentStore((data as { id: string }).id)
      toast.success('Tienda creada')
    } catch (err) {
      toast.error(errorMessage(err).includes('stores_slug_key') || errorMessage(err).includes('Ya existe')
        ? 'Esa dirección de catálogo ya está en uso. Prueba otra.' : errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh px-6 py-12 flex items-center">
      <form onSubmit={submit} className="w-full max-w-md mx-auto space-y-5">
        <div>
          <span className="mb-5 grid size-12 place-items-center rounded-full bg-ink text-lime text-xl font-black" aria-hidden>H</span>
          <h1 className="text-3xl font-bold">Tu zapatería</h1>
          <p className="text-graphite mt-1">Con estos datos armamos tu inventario y tu catálogo público.</p>
        </div>
        <Field label="Nombre de la tienda">
          <Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Calzado La Esquina" />
        </Field>
        <Field label="Dirección del catálogo" hint={`Tus clientes verán: ${location.host}/c/${effectiveSlug || 'tu-tienda'}`}>
          <Input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={effectiveSlug} onChange={(e) => { setSlugTouched(true); setSlug(slugify(e.target.value)) }} />
        </Field>
        <Field label="WhatsApp para pedidos" hint="Con código de país. Ej. 503 7000 0000">
          <Input type="tel" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="503 7000 0000" />
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Crear tienda</Button>
        <p className="text-sm text-graphite text-center">
          Entraste como {session?.user.email}. <button type="button" className="underline" onClick={signOut}>Salir</button>
        </p>
      </form>
    </div>
  )
}
