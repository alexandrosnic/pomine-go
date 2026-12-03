// Credit lines for starter pieces (Wikipedia, CC BY-SA) and places taken from OpenStreetMap (ODbL).

// Only an https link on wikipedia.org (or a subdomain) is rendered as a link.
export function safeWikipediaUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const ok = u.protocol === "https:" && (u.hostname === "wikipedia.org" || u.hostname.endsWith(".wikipedia.org"));
    return ok ? u.href : null;
  } catch {
    return null;
  }
}

export function PieceAttribution({ url }: { url: string | null | undefined }) {
  if (!url) return null;
  const href = safeWikipediaUrl(url);
  return (
    <p className="text-sm text-gray-600">
      From{" "}
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
          Wikipedia
        </a>
      ) : (
        "Wikipedia"
      )}
      , CC BY-SA
    </p>
  );
}

export function PlaceAttribution({ source }: { source: string | null | undefined }) {
  if (source !== "osm") return null;
  return (
    <p className="text-sm text-gray-600">
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">
        © OpenStreetMap contributors
      </a>
    </p>
  );
}
