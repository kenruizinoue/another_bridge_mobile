// Turning a photo or video on the phone (ticket 40). The app itself stays
// in portrait; the viewer turns its own content, so a wide video fills the
// screen even with the iPhone's rotation lock on.

export type Rotation = 0 | 90 | 180 | 270;
export type Size = { width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };

export function nextRotation(rotation: Rotation): Rotation {
  return ((rotation + 90) % 360) as Rotation;
}

// How to open media full screen: a wide picture on a tall screen is
// turned sideways, anything else is left as it is.
export function fullScreenRotation(media: Size | null, box: Size): Rotation {
  if (!media) return 0;
  return media.width > media.height && box.height > box.width ? 90 : 0;
}

// The content's own size inside `box`: the sides swap when it is sideways.
export function turnedSize(box: Size, rotation: Rotation): Size {
  return rotation === 90 || rotation === 270 ? { width: box.height, height: box.width } : box;
}

// The screen's safe edges, as seen by content turned clockwise by
// `rotation` (at 90 the content's left edge is the top of the phone).
export function turnedInsets(i: Insets, rotation: Rotation): Insets {
  if (rotation === 90) return { top: i.right, right: i.bottom, bottom: i.left, left: i.top };
  if (rotation === 180) return { top: i.bottom, right: i.left, bottom: i.top, left: i.right };
  if (rotation === 270) return { top: i.left, right: i.top, bottom: i.right, left: i.bottom };
  return i;
}

// 75 -> "1:15", 3675 -> "1:01:15"
export function clock(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
