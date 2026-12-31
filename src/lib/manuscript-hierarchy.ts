import type { ImportParent } from "@desktop/shared/novel-import"
import { manuscriptTitle } from "./manuscript-export"

type Title = { index: number; title: string }
type Volume = Title & { id: string; parents?: ImportParent[] }

/** The innermost heading is backed by a volume. An empty path has no visible volume. */
export function manuscriptVolumeLabel(volume: Volume): string | undefined {
  return volume.parents === undefined
    ? manuscriptTitle(volume.index, volume.title, "卷")
    : volume.parents.at(-1)?.title
}

export function manuscriptChapterLabel(volume: Pick<Volume, "parents">, chapter: Title): string {
  if (volume.parents === undefined) return manuscriptTitle(chapter.index, chapter.title)
  return volume.parents.length === 0 && chapter.title === "未分章正文" ? "正文" : chapter.title
}

/** Reference selectors lack the surrounding tree. Include all visible ancestors here. */
export function manuscriptGroupReference(volume: Volume): string {
  return volume.parents?.map(parent => parent.title).join(" · ") ?? `第${volume.index}卷 ${volume.title}`
}

export function manuscriptChapterReference(volume: Volume, chapter: Title): string {
  const group = manuscriptGroupReference(volume)
  const label = volume.parents ? manuscriptChapterLabel(volume, chapter) : `第${chapter.index}章 ${chapter.title}`
  return group ? `${group} · ${label}` : label
}

type ManuscriptGroup<V> =
  | { type: "volume"; volume: V }
  | { type: "group"; key: string; title: string; volumes: V[] }

/** Only adjacent volumes sharing an outer heading belong together. Preserve API order. */
export function manuscriptGroups<V extends Volume>(volumes: readonly V[]): ManuscriptGroup<V>[] {
  const result: ManuscriptGroup<V>[] = []
  for (const volume of volumes) {
    const outer = volume.parents?.length === 2 ? volume.parents[0] : undefined
    if (!outer) {
      result.push({ type: "volume", volume })
      continue
    }
    const previous = result.at(-1)
    // The first physical id also distinguishes disjoint runs after a manual edit.
    if (previous?.type === "group" && previous.volumes[0].parents?.[0].start === outer.start && previous.title === outer.title) {
      previous.volumes.push(volume)
    } else {
      result.push({ type: "group", key: `parent:${outer.start}:${volume.id}`, title: outer.title, volumes: [volume] })
    }
  }
  return result
}
