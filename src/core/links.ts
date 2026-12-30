// Sketches in links. hydra.ojack.xyz reads `?code=` as base64 of the URI-encoded text
// (hydra-synth/hydra, src/stores/gallery.js), and this app uses the same encoding for its own links.
export const HYDRA_URL = 'https://hydra.ojack.xyz/'

/** hydra.ojack.xyz answers longer requests with "414 URI Too Long". Measured: 7000 works, 9000 does not. */
export const HYDRA_URL_LIMIT = 8000

export const encodeSketch = (code: string): string => btoa(encodeURIComponent(code))
export const decodeSketch = (encoded: string): string => decodeURIComponent(atob(encoded))

/** Null when the link would be longer than Hydra's server accepts. */
export function hydraLink(code: string): string | null {
  const url = `${HYDRA_URL}?${new URLSearchParams({ code: encodeSketch(code) })}`
  return url.length > HYDRA_URL_LIMIT ? null : url
}

/** The code sits behind the `#`, so it stays in the browser and has no server's length limit. */
export function shareLink(page: string, code: string): string {
  const url = new URL(page)
  url.search = ''
  url.hash = new URLSearchParams({ code: encodeSketch(code) }).toString()
  return url.toString()
}

/** The code inside a link from this app or from Hydra, or null when the link holds none. */
export function codeInLink(link: string): string | null {
  const url = new URL(link)
  const encoded = new URLSearchParams(url.hash.slice(1)).get('code') ?? url.searchParams.get('code')
  return encoded === null ? null : decodeSketch(encoded)
}
