// Places an arm in 3D from its joints in the picture. A fist coming at a webcam grows and slides outwards as it nears,
// so each joint is found on its own line of sight, at the known limb length from the joint before it.
const LENS = 1.15; // focal length in picture heights: a typical laptop webcam

/** Line of sight through a landmark: x to the player's right, y up, per metre of distance. */
export const sight = (p, aspect) => ({ x: (0.5 - p.x) * aspect / LENS, y: (0.5 - p.y) / LENS });
/** How far away someone is whose shoulders (metres wide) look `unit` picture heights wide. */
export const distance = (unit, shoulders) => LENS * shoulders / unit;

/** Where line of sight s comes within len of `from`, nearest the camera.
 * share: how much of the reach towards the camera to believe. Points hold x, y and z, the distance from the camera. */
export function along(from, s, len, soft, share = 1) {
  const n = 1 + s.x * s.x + s.y * s.y, mid = (from.x * s.x + from.y * s.y + from.z) / n;
  const gap = from.x ** 2 + from.y ** 2 + from.z ** 2 - mid * mid * n; // squared distance from the line
  // Near full apparent length a few pixels of noise would look like a big reach, so small reaches count for less.
  const deep = Math.sqrt(Math.max(0, len * len - gap)) / len, half = deep * deep * (1 + soft) / (deep + soft) * len / Math.sqrt(n);
  const z = Math.max(0.15, from.z - (from.z - mid + half) * share);
  return { x: s.x * z, y: s.y * z, z };
}
