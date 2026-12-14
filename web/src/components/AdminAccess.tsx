import { createContext, useContext } from 'react'
import type { StaffMember } from '../api'

/**
 * Who is signed in to the panel and what their role allows (the server decides; this only shapes the screens, so
 * nobody is shown a button that would be refused).
 */
export type AdminAccess = { staff: StaffMember | null; permissions: string[] }

export const AdminAccessContext = createContext<AdminAccess>({ staff: null, permissions: [] })

/** `can('menu.edit')`: whether the signed-in staff member's role allows it. */
export function useAdminAccess() {
  const access = useContext(AdminAccessContext)
  return { ...access, can: (permission: string) => access.permissions.includes(permission) }
}
