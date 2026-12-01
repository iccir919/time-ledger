// Which parts of the Plan page are folded, remembered in a cookie for a year so the server
// draws them the same way next time. Keys: "s:goals", "s:limits", "s:none" for Week's
// sections, and "c:<category id>" for a category's card (Week and Month share it).
// Kept out of client files so server pages can read it too.
export const FOLD_COOKIE = "plan_folded";

const SEPARATOR = ".";

export function parseFolds(value: string | undefined): string[] {
  return value ? value.split(SEPARATOR).filter(Boolean) : [];
}

export const sectionFold = (key: string) => `s:${key}`;
export const cardFold = (categoryId: string) => `c:${categoryId}`;

// In the browser: fold or unfold one key, keeping the rest
export function saveFold(key: string, folded: boolean) {
  const current = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${FOLD_COOKIE}=`))
    ?.slice(FOLD_COOKIE.length + 1);
  const keys = new Set(parseFolds(current));
  if (folded) {
    keys.add(key);
  } else {
    keys.delete(key);
  }
  document.cookie =
    keys.size === 0
      ? `${FOLD_COOKIE}=; path=/; max-age=0; samesite=lax`
      : `${FOLD_COOKIE}=${[...keys].join(SEPARATOR)}; path=/; max-age=31536000; samesite=lax`;
}
