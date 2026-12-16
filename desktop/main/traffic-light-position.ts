/**
 * macOS 系统窗口按钮（交通灯）位置。
 *
 * 渲染层左基准线为固定 16px、中心轴为 x = 24；窗控行高 h-11 = 2.75rem，
 * 根字号 = 16 × uiFontSize / 14，故行中心 = 22 × (uiFontSize / 14) × zoom。
 * 原生圆径恒为 14 DIP（半径 7），不随渲染层缩放，因此：
 * - x 以「可见左缘对齐 16px 基准线」优先；
 * - y 以「圆心与窗控按钮同心」优先。
 * 非 darwin 平台没有系统窗口按钮，返回 null。
 */
export function trafficLightPosition(
  zoom: number,
  uiFontSize: number,
  platform: string = process.platform,
): { x: number; y: number } | null {
  if (platform !== "darwin") return null
  return { x: Math.round(16 * zoom), y: Math.round(22 * (uiFontSize / 14) * zoom - 7) }
}

type WindowButtonTarget = {
  isDestroyed(): boolean
  setWindowButtonPosition(position: { x: number; y: number }): void
}

/** docs/646：系统窗口按钮跟随缩放与界面字号；非 darwin、窗口为空或已销毁时不调用。 */
export function applyWindowButtonPosition(
  target: WindowButtonTarget | null | undefined,
  appearance: { zoom: number; uiFontSize: number },
  platform: string = process.platform,
): void {
  const position = trafficLightPosition(appearance.zoom, appearance.uiFontSize, platform)
  if (!position || !target || target.isDestroyed()) return
  target.setWindowButtonPosition(position)
}
