/**
 * docs/613: the one list of downloadable reader fonts (SIL OFL 1.1, official single files, pinned versions).
 * Shared by the renderer catalogue, the main-process downloader and the data-root ownership classifiers, so the
 * owned file names can never drift from what is downloaded. sha256/bytes were measured on 2026-11-29.
 */
export interface ReaderFontDownload {
  id: string
  url: string
  sha256: string
  bytes: number
  /** File name inside <dataRoot>/reader-fonts */
  file: string
  format: "opentype" | "truetype"
  mime: "font/otf" | "font/ttf"
}

export const READER_FONT_DOWNLOADS: readonly ReaderFontDownload[] = [
  { id: "source-han-serif", url: "https://github.com/adobe-fonts/source-han-serif/raw/release/SubsetOTF/CN/SourceHanSerifCN-Regular.otf",
    sha256: "3754ea669c530e2473354f8f6d9f79680a44d7e26ec7d00eeabee4a7e0753c5d", bytes: 11626108, file: "SourceHanSerifCN-Regular.otf", format: "opentype", mime: "font/otf" },
  { id: "source-han-sans", url: "https://github.com/adobe-fonts/source-han-sans/raw/release/SubsetOTF/CN/SourceHanSansCN-Regular.otf",
    sha256: "e2bc8a2e7f37474b774fff8db758681ece40bb6947a90d571bce9dd60671a8e4", bytes: 8429224, file: "SourceHanSansCN-Regular.otf", format: "opentype", mime: "font/otf" },
  { id: "lxgw-wenkai-screen", url: "https://github.com/lxgw/LxgwWenKai-Screen/releases/download/v1.530/LXGWWenKaiScreen.ttf",
    sha256: "abd13364163e3cd84372b333f2fdcee9efb848634668f1c0ce5788dcd059ee61", bytes: 26095590, file: "LXGWWenKaiScreen.ttf", format: "truetype", mime: "font/ttf" },
  { id: "lxgw-zhenkai", url: "https://github.com/lxgw/LxgwZhenKai/releases/download/v0.827/LXGWZhenKaiSlabGB-Regular.ttf",
    sha256: "bf4ea8c39b51784469020120125715d3075137233fe337b5d0a7327f9dfc03bd", bytes: 17453376, file: "LXGWZhenKaiSlabGB-Regular.ttf", format: "truetype", mime: "font/ttf" },
]

export const READER_FONT_DIRECTORY = "reader-fonts"
export const READER_FONT_INDEX = "reader-fonts/index.json"
const OWNED_FILES = new Set([READER_FONT_INDEX, ...READER_FONT_DOWNLOADS.map(d => `${READER_FONT_DIRECTORY}/${d.file}`)])
/** Exact owned paths (relative to the data root); temporary `.<uuid>.tmp` files are deliberately not owned. */
export function readerFontOwnedFile(path: string) { return OWNED_FILES.has(path) }
export function readerFontOwnedDirectory(path: string) { return path === READER_FONT_DIRECTORY }
export const readerFontDownload = (id: string) => READER_FONT_DOWNLOADS.find(d => d.id === id)
/** Hosts a download may be served from (each redirect hop is checked). */
export const READER_FONT_HOSTS: readonly string[] = ["github.com", "raw.githubusercontent.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]
