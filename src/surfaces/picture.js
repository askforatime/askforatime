/** A picture kept in the bundle as base64, at an address every reader shares. */
export function picture(data, type) {
  return new Response(
    Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
    {
      headers: {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}
