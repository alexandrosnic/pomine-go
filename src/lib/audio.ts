// Public URL of a file in the `audio` storage bucket.
export function audioUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/audio/${path}`;
}

// True when two audio URLs point at the same file (an element reports its src resolved, so compare normalised).
export function sameSrc(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return a === b;
  }
}

// Points an audio element at `src` (unless it already has it) and starts it. `title` is what the now-playing bar shows.
export function playSrc(el: HTMLAudioElement, src: string, title: string): Promise<void> {
  if (!sameSrc(el.src, src)) el.src = src;
  el.dataset.title = title;
  return el.play();
}
