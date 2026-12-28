import { GAME_KIND_LABEL_MAX, parseGameKind } from '@/lib/customGames/constants'

export type SteamRecruitPrefill = {
  label: string
  appId: number
  nameShortened: boolean
}

export function steamRecruitHref(appId: number, name: string): string {
  const query = new URLSearchParams({
    new: '1',
    game_kind: 'steam',
    steam_app_id: String(appId),
    game_name: name,
  })
  return `/custom-games?${query.toString()}`
}

/** URL 값은 게임 메타데이터가 아닌, 기존 생성 폼의 검증된 초깃값으로만 쓴다. */
export function parseSteamRecruitPrefill(query: URLSearchParams): SteamRecruitPrefill | null {
  const keys = ['new', 'game_kind', 'steam_app_id', 'game_name']
  if (keys.some((key) => query.getAll(key).length !== 1)) return null
  if (query.get('new') !== '1' || query.get('game_kind') !== 'steam') return null

  const id = query.get('steam_app_id') ?? ''
  const name = query.get('game_name')?.trim() ?? ''
  if (!/^\d+$/.test(id) || !name) return null

  // 서버의 UTF-16 길이 제한을 지키되 이모지의 surrogate pair는 나누지 않는다.
  let label = ''
  for (const character of name) {
    if (label.length + character.length > GAME_KIND_LABEL_MAX) break
    label += character
  }
  const parsed = parseGameKind('steam', label, Number(id))
  if (!parsed.ok || !parsed.value.steam_app_id || !parsed.value.game_kind_label) return null

  return {
    label: parsed.value.game_kind_label,
    appId: parsed.value.steam_app_id,
    nameShortened: name.length > GAME_KIND_LABEL_MAX,
  }
}
