/** A single mutually exclusive seasonal guest draw. Keep the selected value at app-session scope. */
export type WinterGuest = 'bullfinch' | 'snowman' | 'squirrel' | null;

export function chooseWinterGuest(random: () => number = Math.random): WinterGuest {
  const value = random();
  if (value < 0.15) return 'bullfinch';
  if (value < 0.30) return 'snowman';
  if (value < 0.45) return 'squirrel';
  return null;
}
