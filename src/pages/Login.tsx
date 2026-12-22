import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { supabase, errorMessage } from '../lib/supabase'
import { Button, Field, Input } from '../components/ui'

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
        if (error) throw error
        if (!data.session) setSent(true)
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh flex flex-col md:grid md:grid-cols-2">
      <section className="bg-ink text-white px-6 pt-14 pb-10 md:p-14 flex flex-col justify-between rounded-b-[32px] md:rounded-none md:m-3 md:rounded-[32px]">
        <div>
          <div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-full bg-lime text-ink text-xl font-black">H</span><span className="text-4xl md:text-6xl display">Horma</span></div>
          <p className="mt-3 text-white/70 max-w-xs text-lg">Inventario, ventas y catálogo para tu zapatería. Encuentra cualquier par con una foto.</p>
        </div>
        <div className="mt-10 hidden md:block">
          <div className="flex flex-wrap gap-2" aria-hidden>
            {['35', '36', '37', '38', '39', '40', '41', '42'].map((s, i) => (
              <span key={s} className={`grid h-12 min-w-12 place-items-center rounded-full px-3 font-bold ${i === 3 ? 'bg-lime text-ink' : 'bg-white/10 text-white'}`}>{s}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="flex-1 px-6 py-10 md:p-14 flex items-start md:items-center">
        <div className="w-full max-w-sm mx-auto">
          {sent ? (
            <div>
              <h1 className="text-2xl font-bold mb-2">Revisa tu correo</h1>
              <p className="text-graphite mb-6">Te enviamos un enlace a <strong className="text-ink">{email}</strong> para confirmar la cuenta. Ábrelo desde este teléfono y vuelve a entrar.</p>
              <Button variant="secondary" onClick={() => { setSent(false); setMode('in') }}>Volver a entrar</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <h1 className="text-2xl font-bold">{mode === 'in' ? 'Entrar' : 'Crear cuenta'}</h1>
              <Field label="Correo">
                <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Contraseña" hint={mode === 'up' ? 'Mínimo 8 caracteres' : undefined}>
                <Input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={mode === 'up' ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" className="w-full" loading={busy}>{mode === 'in' ? 'Entrar' : 'Crear cuenta'}</Button>
              <p className="text-sm text-graphite text-center">
                {mode === 'in' ? '¿Primera vez?' : '¿Ya tienes cuenta?'}{' '}
                <button type="button" className="text-cobalt font-medium underline-offset-2 hover:underline" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
                  {mode === 'in' ? 'Crear cuenta' : 'Entrar'}
                </button>
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  )
}
