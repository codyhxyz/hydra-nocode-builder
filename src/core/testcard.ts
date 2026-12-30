// The picture an image block starts with: colour bars, small enough to travel inside a link.
const BARS = ['c9c9c4', 'ecd52b', '3cc8cc', '46c35c', 'e062c6', 'f0523d', '3350e0']
const bars = BARS.map((color, i) => `<path fill='%23${color}' d='M${i * 64} 0h64v192h-64z'/>`).join('')
export const TEST_CARD = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='448' height='256'>${bars}<path d='M0 192h448v64H0z'/><path fill='%23fff' d='M64 192h96v64H64z'/></svg>`
