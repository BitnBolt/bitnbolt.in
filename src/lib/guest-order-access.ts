const STORAGE_KEY = 'bitnbolt_guest_order_tokens';

type TokenMap = Record<string, string>;

function readMap(): TokenMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TokenMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMap(map: TokenMap) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
}

export function saveGuestOrderToken(orderId: string, token: string) {
  if (!orderId || !token) return;
  const map = readMap();
  map[orderId] = token;
  writeMap(map);
}

export function getGuestOrderToken(orderId: string): string | null {
  if (!orderId) return null;
  return readMap()[orderId] || null;
}

export function guestOrderQuery(orderId: string): string {
  const token = getGuestOrderToken(orderId);
  if (!token) return '';
  return `guestToken=${encodeURIComponent(token)}`;
}
