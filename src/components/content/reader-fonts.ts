/**
 * 阅读设置 › 正文字体 catalogue (2026-11-28 user: add the common few dozen fonts).
 * Each entry lists family names as installed on macOS / Windows / common free fonts; the first one
 * present wins. Every stack ends in 宋体 + a generic family so text always renders.
 * Ids: legacy short ids (song/kai/hei/fangsong) keep their original stacks; other built-ins use a
 * stable slug; a font picked from 本机字体 is stored as `local:<family>`.
 */
import { readerFontDownload, type ReaderFontDownload } from "@desktop/shared/reader-font-downloads"

export interface ReaderFont {
  id: string; label: string; families: string[]
  /** shipped with the app (always available) */
  bundled?: boolean
  /** docs/613: official OFL single file the app can download into the data root */
  download?: ReaderFontDownload
  /** listed even when the local font list is unknown (宋体 has a generic fallback) */
  always?: boolean
}
const dl = (id: string) => { const d = readerFontDownload(id); if (!d) throw new Error(`unknown download ${id}`); return d }

/**
 * docs/612 follow-up (user 2026-11-29): OFL 1.1 fonts shipped in public/fonts/reader (see provenance.json, licenses
 * next to the files) and loaded offline with @font-face in desktop.css. Commercial fonts such as 方正瘦金书 / 方正小篆体
 * cannot be redistributed; they are listed by name below and work when installed on the computer.
 */
export const BUNDLED_READER_FONTS = [
  { family: "Zhuque Fangsong (technical preview)", url: "/fonts/reader/ZhuqueFangsong-Regular.woff2" },
  { family: "Smiley Sans", url: "/fonts/reader/SmileySans-Oblique.woff2" },
  { family: "LXGW WenKai", url: "/fonts/reader/LXGWWenKai-Regular.woff2" },
] as const
export interface ReaderFontGroup { label: string; fonts: ReaderFont[] }

const SONG_FALLBACK = ['"Noto Serif SC"', '"Songti SC"', '"STSong"', '"SimSun"', "serif"]
const HEI_FALLBACK = ['"PingFang SC"', '"Microsoft YaHei"', '"Noto Sans SC"', "sans-serif"]

export const READER_FONT_GROUPS: ReaderFontGroup[] = [
  // docs/613: only bundled, downloadable (OFL) and system-shipped fonts. System fonts are shown only when installed.
  { label: "宋体 / 明体", fonts: [
    { id: "song", label: "宋体", families: ["Noto Serif SC", "Songti SC", "STSong", "SimSun"], always: true },
    { id: "source-han-serif", label: "思源宋体", families: ["Source Han Serif SC", "Source Han Serif CN", "Noto Serif CJK SC"], download: dl("source-han-serif") },
    { id: "zhuque-fangsong", label: "朱雀仿宋", families: ["Zhuque Fangsong (technical preview)", "朱雀仿宋（预览测试版）"], bundled: true },
    { id: "songti-sc", label: "宋体-简（macOS）", families: ["Songti SC"] },
    { id: "stsong", label: "华文宋体", families: ["STSong"] },
    { id: "stzhongsong", label: "华文中宋", families: ["STZhongsong"] },
    { id: "simsun", label: "中易宋体（Windows）", families: ["SimSun", "NSimSun"] },
    { id: "simsong", label: "宋体-SimSong（macOS）", families: ["SimSong"] },
    { id: "lxgw-neo-zhisong", label: "霞鹜新致宋", families: ["LXGW Neo ZhiSong", "LXGW Neo ZhiSong Screen"] },
  ] },
  { label: "楷体", fonts: [
    { id: "lxgw-wenkai", label: "霞鹜文楷", families: ["LXGW WenKai", "霞鹜文楷"], bundled: true },
    { id: "lxgw-wenkai-screen", label: "霞鹜文楷 屏幕阅读版", families: ["LXGW WenKai Screen"], download: dl("lxgw-wenkai-screen") },
    { id: "lxgw-zhenkai", label: "霞鹜臻楷", families: ["LXGW ZhenKai Slab GB", "LXGW ZhenKai GB", "LXGW ZhenKai"], download: dl("lxgw-zhenkai") },
    { id: "kai", label: "楷体", families: ["Kaiti SC", "STKaiti", "KaiTi"] },
    { id: "kaiti-sc", label: "楷体-简（macOS）", families: ["Kaiti SC"] },
    { id: "stkaiti", label: "华文楷体", families: ["STKaiti"] },
    { id: "kaiti-win", label: "中易楷体（Windows）", families: ["KaiTi", "KaiTi_GB2312"] },
    { id: "weibei", label: "魏碑-简", families: ["Weibei SC"] },
  ] },
  { label: "黑体", fonts: [
    { id: "source-han-sans", label: "思源黑体", families: ["Source Han Sans SC", "Source Han Sans CN", "Noto Sans CJK SC"], download: dl("source-han-sans") },
    { id: "smiley-sans", label: "得意黑", families: ["Smiley Sans", "得意黑"], bundled: true },
    { id: "hei", label: "黑体", families: ["PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC"] },
    { id: "pingfang", label: "苹方", families: ["PingFang SC"] },
    { id: "yahei", label: "微软雅黑", families: ["Microsoft YaHei", "Microsoft YaHei UI"] },
    { id: "hiragino", label: "冬青黑体", families: ["Hiragino Sans GB"] },
    { id: "lantinghei", label: "兰亭黑", families: ["Lantinghei SC"] },
    { id: "heiti-sc", label: "黑体-简（macOS）", families: ["Heiti SC", "STHeiti"] },
    { id: "simhei", label: "中易黑体（Windows）", families: ["SimHei"] },
    { id: "dengxian", label: "等线", families: ["DengXian"] },
  ] },
  { label: "仿宋", fonts: [
    { id: "fangsong", label: "仿宋", families: ["STFangsong", "FangSong", "FangSong_GB2312"] },
    { id: "stfangsong", label: "华文仿宋", families: ["STFangsong"] },
    { id: "fangsong-win", label: "中易仿宋（Windows）", families: ["FangSong", "FangSong_GB2312"] },
  ] },
  { label: "其他", fonts: [
    { id: "yuanti", label: "圆体-简", families: ["Yuanti SC"] },
    { id: "lishu", label: "隶书", families: ["Baoli SC", "LiSu"] },
    { id: "youyuan", label: "幼圆", families: ["YouYuan"] },
    { id: "xingkai-sc", label: "行楷-简", families: ["Xingkai SC"] },
    { id: "libian", label: "隶变-简", families: ["Libian SC"] },
    { id: "hannotate", label: "手札体-简", families: ["Hannotate SC"] },
    { id: "hanzipen", label: "翩翩体-简", families: ["HanziPen SC"] },
    { id: "lingwai", label: "凌慧体-简", families: ["LingWai SC"] },
    { id: "yuppy", label: "雅痞-简", families: ["Yuppy SC"] },
    { id: "wawati", label: "娃娃体-简", families: ["Wawati SC"] },
  ] },
]

/**
 * Removed catalogue ids (commercial fonts, 2026-11-29). A saved value keeps resolving to the same stack, so an author
 * who has the font installed keeps reading in it; the list shows it under 本机字体 when installed.
 */
export const LEGACY_FONTS: Record<string, string[]> = {
  "fz-shusong": ["FZShuSong-Z01", "FZShuSong-Z01S", "方正书宋_GBK", "方正书宋简体"],
  "fz-shusong-ext": ["FZShuSong-Z01S", "FZShuSong-Z01"],
  "fz-xiaobiaosong": ["FZXiaoBiaoSong-B05", "FZXiaoBiaoSong-B05S", "方正小标宋简体"],
  "fz-kaiti": ["FZKai-Z03", "FZKai-Z03S", "方正楷体_GBK", "方正楷体简体"],
  "fz-fangsong": ["FZFangSong-Z02", "FZFangSong-Z02S", "方正仿宋_GBK", "方正仿宋简体"],
  "fz-weibei": ["FZWeiBei-S03", "FZWeiBei-S03S", "方正魏碑简体"],
  "fz-shoujin": ["FZShouJinShu-S10", "FZShouJinShu-S10S", "方正瘦金书简体", "方正瘦金书_GBK"],
  "fz-xiaozhuan": ["FZXiaoZhuanTi-S13T", "FZXiaoZhuanTi-S13", "方正小篆体"],
  "fz-xingkai": ["FZXingKai-S04", "FZXingKai-S04S", "方正行楷简体"],
  "fz-shuti": ["FZShuTi", "FZShuTi-S05", "方正舒体"],
  "fz-yaoti": ["FZYaoTi", "FZYaoti", "方正姚体"],
  "hanyi-songti": ["HYShuSongErS", "HYShuSong", "汉仪书宋二简"],
  "hanyi-kaiti": ["HYKaiTiS", "HYKaiTi", "汉仪楷体简"],
  "hanyi-shangwei": ["HYShangWeiShouShuW", "汉仪尚巍手书W"],
  "hanyi-xuejun": ["HYXueJunJ", "汉仪雪君体简"],
  "stliti": ["STLiti"], "stxinwei": ["STXinwei"], "stcaiyun": ["STCaiyun"], "sthupo": ["STHupo"], "stxingkai": ["STXingkai"],
  "harmony-sans": ["HarmonyOS Sans SC"],
  "alibaba-puhui": ["Alibaba PuHuiTi 3.0", "Alibaba PuHuiTi 2.0", "Alibaba PuHuiTi", "AlibabaPuHuiTi"],
  "misans": ["MiSans", "MiSans VF"],
}

const BY_ID = new Map(READER_FONT_GROUPS.flatMap(g => g.fonts).map(f => [f.id, f]))
const LEGACY_FALLBACK: Record<string, string[]> = { hei: HEI_FALLBACK }

export const LOCAL_PREFIX = "local:"
export const fontById = (id: string) => BY_ID.get(id)
export const DOWNLOADABLE_READER_FONTS = READER_FONT_GROUPS.flatMap(g => g.fonts).filter(f => !!f.download)
/** FontFace name a downloaded file is registered under (never the file's own family, which may collide). */
export const downloadedFamily = (id: string) => `ShakeInk Reader ${id}`

export type ReaderFontState = "bundled" | "installed" | "downloaded" | "downloadable" | "hidden"
/** docs/613 §3.1: a font is either usable (bundled / installed / downloaded), downloadable, or not listed. */
export function fontState(font: ReaderFont, local: Set<string> | null, downloaded: Set<string>): ReaderFontState {
  if (font.bundled) return "bundled"
  if (local && font.families.some(f => local.has(f))) return "installed"
  if (font.download && downloaded.has(font.id)) return "downloaded"
  if (font.download) return "downloadable"
  if (font.always) return "installed"
  return "hidden"
}
/** Groups and fonts to list; empty groups are dropped. An unknown local list hides every system font. */
export function visibleFontGroups(local: Set<string> | null, downloaded: Set<string>): ReaderFontGroup[] {
  return READER_FONT_GROUPS.map(g => ({ ...g, fonts: g.fonts.filter(f => fontState(f, local, downloaded) !== "hidden") })).filter(g => g.fonts.length > 0)
}

export const FONT_ERROR_CODES = ["FONT_NETWORK", "FONT_REDIRECT_BLOCKED", "FONT_TOO_LARGE", "FONT_TIMEOUT", "FONT_CHECKSUM", "FONT_WRITE", "FONT_CANCELLED", "FONT_UNKNOWN_ID"] as const
export function fontErrorMessage(code: string): string {
  if (/^FONT_HTTP_\d{3}$/.test(code)) return `字体服务器返回错误（HTTP ${code.slice(10)}），请稍后重试。`
  switch (code) {
    case "FONT_NETWORK": return "网络连接失败，未能下载字体文件。请检查网络或代理设置后重试。"
    case "FONT_REDIRECT_BLOCKED": return "下载地址跳转到了不受信任的位置，已停止下载。"
    case "FONT_TOO_LARGE": return "下载的文件比预期大，已停止下载。"
    case "FONT_TIMEOUT": return "下载超过 30 秒没有收到数据，已停止。请检查网络后重试。"
    case "FONT_CHECKSUM": return "文件校验失败，下载内容与官方发布的字体不一致，未安装。"
    case "FONT_WRITE": return "无法写入应用数据目录，请检查磁盘空间和权限。"
    case "FONT_CANCELLED": return "已取消安装。"
    case "FONT_UNKNOWN_ID": return "未知的字体，未安装。"
    default: return "字体安装失败，请稍后重试。"
  }
}

/** CSS font-family for a reader font id; "" for 跟随设置. Downloaded fonts put their app-owned name first. */
export function readerFontFamily(id: string, downloaded?: Set<string>): string {
  if (id === "inherit") return ""
  const families = id.startsWith(LOCAL_PREFIX) ? [id.slice(LOCAL_PREFIX.length)] : BY_ID.get(id)?.families ?? LEGACY_FONTS[id]
  if (!families) return SONG_FALLBACK.join(", ")
  const fallback = LEGACY_FALLBACK[id] ?? SONG_FALLBACK
  const own = [...(downloaded?.has(id) ? [`"${downloadedFamily(id)}"`] : []), ...families.map(f => `"${f}"`)]
  return [...own, ...fallback.filter(f => !own.includes(f))].join(", ")
}

/** Usable now: bundled, installed locally, or downloaded. */
export const fontInstalled = (font: ReaderFont, local: Set<string> | null, downloaded = new Set<string>()) => ["bundled", "installed", "downloaded"].includes(fontState(font, local, downloaded))

/** A stored value: "inherit", a built-in id, `local:<family>`, or (forward-compatible) a raw family name. */
export function validReaderFont(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !/["\\\u0000-\u001f\u007f]/.test(value)
}
