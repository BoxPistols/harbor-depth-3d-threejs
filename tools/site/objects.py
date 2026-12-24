"""建物・木・消波ブロック・係留中の船のデータを作る。実測の点群と空中写真（VIRTUAL SHIZUOKA 2021年）から拾う。

  python3 -I tools/site/objects.py grids      点群と写真を 0.2m 格子にそろえる（はじめに1回）
  python3 -I tools/site/objects.py buildings  建物        → buildings.json
  python3 -I tools/site/objects.py trees      木と生け垣  → trees.bin
  python3 -I tools/site/objects.py blocks     消波ブロック → blocks.bin
  python3 -I tools/site/objects.py boats      係留中の船  → boats.json
陸の面のもと（core_shape.py shape）を先に作っておくこと。
"""
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

STEPS = {"grids": "objects_grid", "buildings": "objects_buildings", "trees": "objects_trees", "blocks": "objects_blocks", "boats": "objects_boats"}

if __name__ == "__main__":
    for step in (list(STEPS) if sys.argv[1:] == ["all"] else sys.argv[1:]):
        getattr(importlib.import_module(STEPS[step]), step)()
