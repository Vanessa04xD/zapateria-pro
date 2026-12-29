import { toast } from 'sonner'
import { Share2, UserPlus, X } from 'lucide-react'
import { useSession } from '../lib/session'
import { useInvites, useTeam, useTeamActions } from '../lib/queries'
import { errorMessage } from '../lib/supabase'
import { Button } from './ui'

const PERMS_STAFF = 'Vende, hace cambios y devoluciones, busca, agrega zapatos y pares, y cierra caja. No anula ventas, no cambia precios ni ajusta inventario, y no genera fotos con IA.'

/** Equipo de la tienda: invitar empleados con un código y quitar accesos. Solo dueña. */
export function TeamSection({ storeId, storeName }: { storeId: string; storeName: string }) {
  const { session } = useSession()
  const team = useTeam(storeId)
  const invites = useInvites(storeId, true)
  const act = useTeamActions(storeId)

  const shareInvite = async (code: string) => {
    const link = `${location.origin}/?invitacion=${code}`
    const text = `Te invito a usar Horma en ${storeName}. Entra a ${link} con tu correo y usa el código ${code}.`
    if (navigator.share) await navigator.share({ title: 'Invitación a Horma', text }).catch(() => {})
    else { await navigator.clipboard.writeText(text); toast.success('Invitación copiada') }
  }

  const newInvite = async () => {
    try {
      const inv = await act.invite.mutateAsync('staff')
      await shareInvite(inv.code)
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <section className="card p-4">
      <h2 className="font-semibold">Equipo</h2>
      <p className="text-sm text-graphite mt-1">{PERMS_STAFF}</p>

      <ul className="mt-3 divide-y divide-rule">
        {(team.data ?? []).map((m) => {
          const me = m.user_id === session?.user.id
          return (
            <li key={m.user_id} className="flex items-center gap-3 py-2.5">
              <span className="grid size-9 place-items-center rounded-full bg-mist font-bold uppercase">{(m.display_name ?? m.email ?? '?')[0]}</span>
              <span className="flex-1 min-w-0 text-sm">
                <span className="block font-semibold truncate">{m.display_name ?? m.email ?? 'Sin nombre'}{me ? ' (tú)' : ''}</span>
                <span className="text-graphite">{m.role === 'owner' ? 'Dueña' : 'Empleado'}{m.display_name && m.email ? ` · ${m.email}` : ''}</span>
              </span>
              {!me && (
                <Button variant="ghost" size="sm" aria-label={`Quitar a ${m.display_name ?? m.email}`}
                  onClick={() => { if (confirm(`¿Quitarle el acceso a ${m.display_name ?? m.email}?`)) act.remove.mutate(m.user_id, { onError: (e) => toast.error(errorMessage(e)), onSuccess: () => toast.success('Acceso quitado') }) }}>
                  <X className="size-4" /> Quitar
                </Button>
              )}
            </li>
          )
        })}
      </ul>

      {(invites.data ?? []).length > 0 && (
        <div className="mt-3 rounded-md bg-mist p-3 text-sm">
          <p className="font-semibold mb-1">Invitaciones sin usar</p>
          <ul className="space-y-1">
            {invites.data!.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2">
                <span><span className="font-mono font-bold tracking-wider">{i.code}</span> <span className="text-graphite">· vence {new Date(i.expires_at).toLocaleDateString('es-SV', { day: 'numeric', month: 'short' })}</span></span>
                <button onClick={() => shareInvite(i.code)} className="rounded-full bg-plate p-2" aria-label={`Compartir código ${i.code}`}><Share2 className="size-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Button className="mt-3" variant="secondary" loading={act.invite.isPending} onClick={newInvite}><UserPlus className="size-4" /> Invitar empleado</Button>
      <p className="text-xs text-graphite mt-2">Cada código sirve una vez y vence en 7 días.</p>
    </section>
  )
}
