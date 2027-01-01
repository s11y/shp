// Both take the place as the owner typed it: an address, a name or coordinates. Google looks it up.

// Google's embedded map. It needs no API key, but Google does not document it, so a page must still say
// where the place is without it.
export const mapEmbedUrl = (query: string) => `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed&hl=ja`;

// Opens the directions in the Google Maps app, or on its site (developers.google.com/maps/documentation/urls).
export const directionsUrl = (query: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
