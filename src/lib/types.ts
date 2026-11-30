export type Place = {
  id: string;
  names: Record<string, string>;
  lat: number;
  lng: number;
  radius_m: number;
  source: string;
  piece_count: number;
};

export type NearbyPlace = Place & { distance_m: number };

export type Piece = {
  id: string;
  author_handle: string;
  is_house: boolean;
  text: string;
  is_translation: boolean;
  audio_path: string | null;
  original_lang: string;
  quality: number | string;
  rating_count: number;
  attribution_url: string | null;
};
