import type { Session } from 'next-auth';

type OrderAccessFields = {
  userId: { toString(): string } | string;
  guestAccessToken?: string | null;
};

function resolveOwnerId(userId: OrderAccessFields['userId']): string {
  if (!userId) return '';
  if (typeof userId === 'string') return userId;
  const asObj = userId as { _id?: { toString(): string }; toString(): string };
  if (asObj._id) return String(asObj._id);
  return String(userId);
}

/** Session owner or matching guestAccessToken may access the order. */
export function canAccessOrder(
  order: OrderAccessFields,
  session: Session | null | undefined,
  guestToken?: string | null
): boolean {
  const ownerId = resolveOwnerId(order.userId);
  if (session?.user?.id && ownerId === session.user.id) return true;

  const token = typeof guestToken === 'string' ? guestToken.trim() : '';
  if (token && order.guestAccessToken && token === order.guestAccessToken) return true;

  return false;
}

export function extractGuestToken(req: Request, bodyToken?: unknown): string | null {
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get('guestToken');
  if (fromQuery) return fromQuery;
  const header = req.headers.get('x-guest-order-token');
  if (header) return header.trim();
  if (typeof bodyToken === 'string' && bodyToken.trim()) return bodyToken.trim();
  return null;
}
