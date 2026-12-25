// キーボードで地点を選ぶときの、照準の印。3Dにキーボードの位置があるときだけ、板に隠れていない所の真ん中に出す（src/styles/base.css）
export class Aim {
  private el = document.createElement("i");
  constructor(host: HTMLElement) { this.el.className = "aim"; host.append(this.el); }
  place(at: { x: number; y: number }) { this.el.style.translate = `${at.x.toFixed(1)}px ${at.y.toFixed(1)}px`; }
  dispose() { this.el.remove(); }
}
