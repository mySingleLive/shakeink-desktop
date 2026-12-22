import type { CommandLine } from "electron"

// The offline renderer blocks HTTP(S). On macOS Chromium can initialize its
// shared dictionary cache before the verified session path is available.
export function configureChromiumCache(commandLine: Pick<CommandLine, "getSwitchValue" | "appendSwitch">, platform: NodeJS.Platform) {
  if (platform !== "darwin") return
  const feature = "CompressionDictionaryTransport"
  const disabled = commandLine.getSwitchValue("disable-features")
  if (disabled.split(",").some(entry => entry.split("<", 1)[0].trim() === feature)) return
  commandLine.appendSwitch("disable-features", disabled ? disabled + "," + feature : feature)
}
