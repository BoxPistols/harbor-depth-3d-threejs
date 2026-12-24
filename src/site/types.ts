// 実在の港のデータの形。tools/site が作る public/data/sites/<港>/ の中身と対になる
// 場面の座標は m：x＝東、z＝南、y＝上（海面が 0、東京湾平均海面＝T.P. 基準）

/** 平面の点 [x, z]（m） */
export type Pt = [number, number];

/** 格子のデータの置き方。升 (c, r) の中心は (x0 + (c + 0.5) × step, z0 + (r + 0.5) × step)。r は北から南 */
export interface GridMeta { file: string; cols: number; rows: number; step: number; x0: number; z0: number }

/** 使ったデータの出典 */
export interface SiteSource { name: string; url: string; licence: string; note?: string }

export interface SiteMeta {
  id: string;
  /** 港の名前と所在地 */
  name: string;
  place: string;
  /** 原点の座標（平面直角座標系の EPSG 番号と、東・北の m） */
  origin: { epsg: number; e: number; n: number };
  /** 場面の座標 → 経緯度の一次式：経度 = lon0 + lonX·x + lonZ·z、緯度 = lat0 + latX·x + latZ·z */
  geo: { lon0: number; lat0: number; lonX: number; lonZ: number; latX: number; latZ: number };
  survey: {
    /** 海の底を測った日と、陸を測った日（YYYY-MM-DD） */
    sea: string;
    land: string;
    datum: string;
  };
  /** 海底の高さ。int16・cm・行ごとの差分。測っていない所と陸の下は、描くためだけに周りから延ばした値 */
  depth: GridMeta;
  /** depth と同じ並びの種類。uint8（SeaKind） */
  kind: GridMeta;
  /** 海面を描くための場。uint8×4：岸までの距離・外海への開き・測った範囲・砕波（SEA_FIELD） */
  sea: GridMeta;
  /** 周り 8km の海面の場。uint8×2：岸までの距離・外海への開き */
  seaFar: GridMeta;
  /** 陸の面。頂点（int16。x・y・z の順の列ごとの差分。x と z は 5cm、y は 1cm 単位）と、三角形の番号（int32。差分） */
  land: { file: string; vertices: number; triangles: number };
  /** 岸壁・防波堤の縦の面。int16×6 の並び（x0, z0, y0, x1, z1, y1） */
  walls: { file: string; count: number };
  sources: SiteSource[];
}

/** 場面の座標（m）の四角。西の端が x0、北の端が z0 */
export interface SceneRect { x0: number; z0: number; x1: number; z1: number }

/** 升の種類。filled は、測った升から 3m 以内の抜け（岸壁ぎわ・外れた点の跡）を周りから補った所。計算には使わない */
export const SeaKind = { unmeasured: 0, measured: 1, land: 2, filled: 3 } as const;

/** sea の各成分の読み方（0〜255 → 意味のある値） */
export const SEA_FIELD = {
  /** 岸までの距離（m）。海が正、陸が負 */
  distance: (v: number) => (v - 128) * 0.5,
  /** 周り 8km の場の、岸までの距離（m） */
  distanceFar: (v: number) => (v - 128) * 8,
} as const;

/** 必要な水深（m）と、判定・掘る量の計算に使う海の区画 */
export type ZoneKind = "channel" | "basin" | "berth" | "ground";
