export interface AdminOverview {
  generatedAt: string
  users: { total: number; newInPeriod: number; activeInPeriod: number }
  orders: { total: number; open: number; completedInPeriod: number; cancelledInPeriod: number }
  coins: { issuedMinor: number; redeemedMinor: number; currency: string }
}

export interface AdminAuditEvent {
  id: string
  actorId: string
  action: string
  resourceType: string
  resourceId: string
  createdAt: string
  metadata: Record<string, string | number | boolean | null>
}
