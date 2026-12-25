import type { MouseEvent } from "react";
import { Icon } from "./Icon";

/** 音を出す・止めるボタン。名前は「サウンド」で変えず、オンとオフは押されているか（aria-pressed）と表示の文字で示す */
export const SoundButton = ({ on, onClick, className = "" }: { on: boolean; onClick: (e: MouseEvent) => void; className?: string }) => (
  <button type="button" className={`sound ${className}`.trim()} aria-pressed={on} aria-label="サウンド" onClick={onClick}>
    <Icon name={on ? "volume" : "mute"} /><span className="lbl">サウンド</span><span className="state">{on ? "ON" : "OFF"}</span>
  </button>
);
