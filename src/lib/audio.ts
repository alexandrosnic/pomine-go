// Public URL of a file in the `audio` storage bucket.
export function audioUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/audio/${path}`;
}
