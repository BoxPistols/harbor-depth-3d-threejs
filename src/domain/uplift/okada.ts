// Okada (1985)：矩形の断層がずれたときの、地表の変位（半無限の弾性体）。
// Beauducel の okada85.m と同じ組み立て。Python版（cutde で検証済み）の出力と照合して試験する

export interface Fault {
  /** 断層の中心の真上の地点（km）。東と北 */
  e: number;
  n: number;
  /** 断層の中心の深さ（km） */
  depth: number;
  /** 走向・傾斜・すべり角（度） */
  strike: number;
  dip: number;
  rake: number;
  /** 長さと幅（km） */
  length: number;
  width: number;
  /** すべり量（m） */
  slip: number;
}

export interface Displacement { e: number; n: number; z: number }

const EPS = 1e-14;
const NU = 0.25;

/** 地点（東 e・北 n、km）の変位（m）。上向きが正 */
export function okada85(e: number, n: number, f: Omit<Fault, "e" | "n">): Displacement {
  const { depth, length: L, width: W, slip } = f;
  const st = (f.strike * Math.PI) / 180, di = (f.dip * Math.PI) / 180, ra = (f.rake * Math.PI) / 180;
  const U1 = Math.cos(ra) * slip, U2 = Math.sin(ra) * slip;
  const cd = Math.cos(di), sd = Math.sin(di);
  const d = depth + (sd * W) / 2;
  const ec = e + (Math.cos(st) * cd * W) / 2;
  const nc = n - (Math.sin(st) * cd * W) / 2;
  const x = Math.cos(st) * nc + Math.sin(st) * ec + L / 2;
  const y = Math.sin(st) * nc - Math.cos(st) * ec + cd * W;
  const p = y * cd + d * sd;
  const q = y * sd - d * cd;
  const k = 1 - 2 * NU;

  const R = (xi: number, eta: number) => Math.sqrt(xi * xi + eta * eta + q * q);
  const I5 = (xi: number, eta: number, r: number) => {
    if (Math.abs(xi) < EPS) return 0;
    const X = Math.sqrt(xi * xi + q * q);
    return k * (2 / cd) * Math.atan((eta * (X + q * cd) + X * (r + X) * sd) / (xi * (r + X) * cd));
  };
  const I4 = (db: number, eta: number, r: number) => (k / cd) * (Math.log(r + db) - sd * Math.log(r + eta));
  const I3 = (eta: number, r: number) => {
    const yb = eta * cd + q * sd, db = eta * sd - q * cd;
    return k * (yb / (cd * (r + db)) - Math.log(r + eta)) + (sd / cd) * I4(db, eta, r);
  };
  const I2 = (eta: number, r: number) => k * -Math.log(r + eta) - I3(eta, r);
  const I1 = (xi: number, eta: number, r: number) => {
    const db = eta * sd - q * cd;
    return k * (-xi / (cd * (r + db))) - (sd / cd) * I5(xi, eta, r);
  };
  const at = (xi: number, eta: number, r: number) => (Math.abs(q) < EPS ? 0 : Math.atan((xi * eta) / (q * r)));

  // 横ずれ（ss）と縦ずれ（ds）の成分。[x, y, z] を返す
  const ss = (xi: number, eta: number): [number, number, number] => {
    const r = R(xi, eta), db = eta * sd - q * cd;
    return [
      (xi * q) / (r * (r + eta)) + at(xi, eta, r) + I1(xi, eta, r) * sd,
      ((eta * cd + q * sd) * q) / (r * (r + eta)) + (q * cd) / (r + eta) + I2(eta, r) * sd,
      (db * q) / (r * (r + eta)) + (q * sd) / (r + eta) + I4(db, eta, r) * sd,
    ];
  };
  const ds = (xi: number, eta: number): [number, number, number] => {
    const r = R(xi, eta), db = eta * sd - q * cd;
    return [
      q / r - I3(eta, r) * sd * cd,
      ((eta * cd + q * sd) * q) / (r * (r + xi)) + cd * at(xi, eta, r) - I1(xi, eta, r) * sd * cd,
      (db * q) / (r * (r + xi)) + sd * at(xi, eta, r) - I5(xi, eta, r) * sd * cd,
    ];
  };
  // Chinnery の記法：4隅の値の足し引き
  const ch = (fn: typeof ss) => {
    const a = fn(x, p), b = fn(x, p - W), c = fn(x - L, p), g = fn(x - L, p - W);
    return [0, 1, 2].map((i) => a[i] - b[i] - c[i] + g[i]);
  };
  const s = ch(ss), t = ch(ds);
  const u = [0, 1, 2].map((i) => (-U1 / (2 * Math.PI)) * s[i] - (U2 / (2 * Math.PI)) * t[i]);
  return { e: Math.sin(st) * u[0] - Math.cos(st) * u[1], n: Math.cos(st) * u[0] + Math.sin(st) * u[1], z: u[2] };
}

/** 複数の断層の変位を足し合わせる。e, n は共通の原点からの km */
export function displacement(e: number, n: number, faults: readonly Fault[], scale = 1): Displacement {
  const out = { e: 0, n: 0, z: 0 };
  for (const f of faults) {
    const u = okada85(e - f.e, n - f.n, f);
    out.e += u.e * scale; out.n += u.n * scale; out.z += u.z * scale;
  }
  return out;
}

/** モーメントマグニチュード（剛性率 30GPa） */
export function momentMagnitude(faults: readonly Fault[], mu = 3e10): number {
  const m0 = faults.reduce((s, f) => s + mu * f.length * 1e3 * f.width * 1e3 * f.slip, 0);
  return (2 / 3) * (Math.log10(m0) - 9.1);
}
