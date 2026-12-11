export type TalkOver = boolean | null;
export type Listening = "asked-on" | "asked-off" | "headphones" | "speakers";

export interface DeviceList {
  enumerateDevices(): Promise<MediaDeviceInfo[]>;
}

const HEADSET = /head(?:phone|set)|air ?pods|ear(?:bud|phone|pod)s?|\bbuds\b|\bbeats\b/i;

export const wearsHeadphones = async (devices: DeviceList, inputLabel: string): Promise<boolean> => {
  const all = await devices.enumerateDevices().catch((): MediaDeviceInfo[] => []);
  const outputs = all.filter((device) => device.kind === "audiooutput");
  const active = outputs.find((device) => device.deviceId === "default") ?? outputs[0];
  if (active && active.label !== "") return HEADSET.test(active.label);
  return HEADSET.test(inputLabel);
};

export const listeningOf = (asked: TalkOver, headphones: boolean): Listening => {
  if (asked === true) return "asked-on";
  if (asked === false) return "asked-off";
  return headphones ? "headphones" : "speakers";
};

export const talksOver = (listening: Listening): boolean =>
  listening === "asked-on" || listening === "headphones";
