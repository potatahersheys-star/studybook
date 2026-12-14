export const COLORS = [
  { id: 'yellow', label: 'Yellow', css: '#facc15' },
  { id: 'green', label: 'Green', css: '#4ade80' },
  { id: 'blue', label: 'Blue', css: '#38bdf8' },
  { id: 'pink', label: 'Pink', css: '#f472b6' },
  { id: 'orange', label: 'Orange', css: '#fb923c' },
] as const;

export const colorById = (id: string | null) => COLORS.find((c) => c.id === id) ?? COLORS[0];
