// Points on a puffy 3D heart (like a pillow), roughly inside -1..1 on every axis.
// x to the right, y down (screen direction), z toward/away from the viewer.

const inside = (x, y) => (x * x + y * y - 1) ** 3 - x * x * y * y * y

export function heartPoint3D() {
  // every fourth point sits exactly on the outline so the silhouette stays crisp
  if (Math.random() < 0.25) {
    const t = Math.random() * Math.PI * 2
    const x = 16 * Math.sin(t) ** 3
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
    return [x / 17.2, -(y + 2.4) / 17.2, (Math.random() - 0.5) * 0.06]
  }
  // the rest: uniform over the heart's area, pushed out in z to form the two curved faces
  for (;;) {
    const x = (Math.random() * 2 - 1) * 1.2
    const y = Math.random() * 2.4 - 1.1
    const f = inside(x, y)
    if (f > 0) continue
    const depth = Math.min(1, -f) ** 0.3 // 0 at the edge, 1 in the middle
    const side = Math.random() < 0.5 ? -1 : 1
    return [x * 0.8, -(y - 0.12) * 0.8, side * 0.4 * depth]
  }
}
