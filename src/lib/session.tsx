import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import type { Membership } from './types'

interface Ctx {
  session: Session | null
  loading: boolean
  memberships: Membership[]
  current: Membership | null
  setCurrentStore: (storeId: string) => void
  refreshMemberships: () => Promise<void>
  signOut: () => Promise<void>
}

const SessionContext = createContext<Ctx | null>(null)
const STORE_KEY = 'horma.currentStore'

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [storeId, setStoreId] = useState<string | null>(() => localStorage.getItem(STORE_KEY))

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthLoading(false) })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  const membershipsQ = useQuery({
    queryKey: ['memberships', userId],
    enabled: !!userId,
    queryFn: async (): Promise<Membership[]> => {
      const { data, error } = await supabase
        .from('store_members')
        .select('role, store:stores(*)')
        .eq('user_id', userId!)
        .order('created_at')
      if (error) throw error
      return (data ?? []) as unknown as Membership[]
    },
  })

  const memberships = membershipsQ.data ?? []
  const current = useMemo(
    () => memberships.find((m) => m.store.id === storeId) ?? memberships[0] ?? null,
    [memberships, storeId],
  )

  const value: Ctx = {
    session,
    loading: authLoading || (!!userId && membershipsQ.isLoading),
    memberships,
    current,
    setCurrentStore: (id) => { localStorage.setItem(STORE_KEY, id); setStoreId(id); qc.invalidateQueries() },
    refreshMemberships: async () => { await membershipsQ.refetch() },
    signOut: async () => { await supabase.auth.signOut(); qc.clear() },
  }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession fuera de SessionProvider')
  return ctx
}

/** true si la persona es dueña de la tienda activa (los empleados tienen permisos limitados). */
export function useIsOwner() {
  return useSession().current?.role === 'owner'
}

/** La tienda activa. Solo usar dentro de rutas protegidas. */
export function useStore() {
  const { current } = useSession()
  if (!current) throw new Error('No hay tienda activa')
  return current.store
}
