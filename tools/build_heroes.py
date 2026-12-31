#!/usr/bin/env python3
"""生成 Dota 2 随机英雄工具所需的英雄数据（assets/js/heroes.js）。

数据来源：
  1. Dota 2 官网中文英雄列表（中文名、官方英文名、主属性、难度）
     https://www.dota2.com/datafeed/herolist?language=schinese
  2. OpenDota / dotaconstants 英雄常量（头像文件名、定位、基础属性、攻击类型）
     https://raw.githubusercontent.com/odota/dotaconstants/master/build/heroes.json

用法：
  python tools/build_heroes.py
  python tools/build_heroes.py --zh-json herolist.json --raw-json heroes.json
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from datetime import date
from pathlib import Path

OFFICIAL_URL = "https://www.dota2.com/datafeed/herolist?language=schinese"
RAW_URL = "https://raw.githubusercontent.com/odota/dotaconstants/master/build/heroes.json"
CDN_BASE = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/"

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = ROOT / "assets" / "js" / "heroes.js"

# 官方 datafeed 中的主属性编号：0 力量 / 1 敏捷 / 2 智力 / 3 全才
ATTR_BY_CODE = {0: "str", 1: "agi", 2: "int", 3: "all"}

# 图鉴排列顺序：与官方英雄界面一致，按 力量 → 敏捷 → 智力 → 全才 分组；
# 同一属性内保持官方英雄列表（datafeed）的先后顺序，新英雄自然落在所属属性组的末尾。
ATTR_ORDER = ["str", "agi", "int", "all"]

# 仅用于搜索的中文俗称与英文缩写，不参与界面展示。
SEARCH_ALIASES = {
    1: ["敌法", "am"],
    2: ["斧头", "axe"],
    3: ["痛苦之源", "bane", "祸乱"],
    4: ["bs", "嗜血狂魔"],
    5: ["冰女", "cm"],
    6: ["小黑", "dr", "卓尔"],
    7: ["小牛", "es", "撼地神牛"],
    8: ["剑圣", "jugg"],
    9: ["白虎", "potm"],
    10: ["水人", "morph"],
    11: ["sf"],
    12: ["猴子", "pl", "幻影长矛"],
    13: ["精灵龙"],
    14: ["屠夫", "胖子"],
    15: ["电魂", "电棍"],
    16: ["sk", "sand king"],
    17: ["蓝猫", "storm"],
    18: ["斯温"],
    19: ["山岭巨人"],
    20: ["vs", "复仇"],
    21: ["风行", "wr", "windrunner"],
    22: ["电男"],
    23: ["船长"],
    25: ["火女", "秀逗魔导士"],
    26: ["恶魔巫师"],
    27: ["小y", "ss"],
    28: ["大鱼人", "大鱼"],
    29: ["潮汐", "th", "tide"],
    30: ["wd", "巫医"],
    31: [],
    32: ["隐刺", "隐形刺客"],
    33: [],
    34: ["tk"],
    35: ["火枪", "矮子"],
    36: ["nec", "死灵法师", "necrolyte"],
    37: ["wl"],
    38: ["bm"],
    39: ["女王", "qop"],
    40: ["剧毒", "veno"],
    41: ["虚空", "fv", "void"],
    42: ["骷髅王", "wk", "skeleton king"],
    43: ["dp"],
    44: ["pa", "幻刺"],
    45: ["骨法"],
    46: ["ta", "圣堂"],
    47: ["毒龙", "亚龙"],
    48: ["月骑", "月之骑士"],
    49: ["龙骑", "dk"],
    50: ["暗牧"],
    51: ["发条", "cw", "发条地精", "rattletrap"],
    52: ["老鹿", "受折磨的灵魂"],
    53: ["先知", "np", "furion", "prophet"],
    54: ["小狗", "naix", "食尸鬼"],
    55: ["兔子", "ds", "黑贤"],
    56: ["骨弓", "骷髅射手"],
    57: ["全能", "omni"],
    58: ["小鹿"],
    59: ["神灵", "神灵武士"],
    60: ["夜魔", "ns"],
    61: ["蜘蛛", "brood"],
    62: ["赏金", "bh"],
    63: ["蚂蚁"],
    64: ["双头龙", "thd"],
    65: ["蝙蝠", "bat"],
    66: ["圣骑士"],
    67: ["spe", "幽鬼"],
    68: ["aa", "冰魂"],
    69: ["末日", "doom"],
    70: ["拍拍熊", "拍拍", "熊战", "ursa"],
    71: ["白牛", "sb", "裂魂"],
    72: ["飞机", "gyro", "直升机"],
    73: ["炼金", "alch"],
    74: ["卡尔"],
    75: ["沉默", "sil"],
    76: ["黑鸟", "od", "outworld devourer", "殁境"],
    77: ["狼人"],
    78: ["熊猫", "熊猫酒仙", "brew"],
    79: ["毒狗", "sd"],
    80: ["熊德", "ld", "熊德鲁伊"],
    81: ["ck", "混沌"],
    82: ["地卜师", "地卜"],
    83: ["大树", "treant", "tree", "树精"],
    84: ["蓝胖", "om", "食人魔"],
    85: ["尸王", "不朽"],
    86: ["rub", "拉比克"],
    87: ["萨尔", "干扰"],
    88: ["小强", "nyx", "地穴刺客"],
    89: ["小娜迦", "naga", "娜迦"],
    90: ["光法", "kotl"],
    91: ["小精灵", "io", "wisp"],
    92: ["死灵龙"],
    93: ["小鱼人", "小鱼"],
    94: ["一姐", "medusa"],
    95: ["巨魔", "troll"],
    96: ["人马", "centaur", "半人马"],
    97: ["猛犸", "magnataur"],
    98: ["timber", "shredder"],
    99: ["钢背", "刚背兽", "bb"],
    100: ["海民", "巨牙"],
    101: ["天怒", "sm"],
    102: ["abba", "死骑"],
    103: ["大牛", "et", "上古"],
    104: ["军团", "lc"],
    105: ["炸弹人"],
    106: ["火猫", "ember", "灰烬"],
    107: ["土猫", "大地"],
    108: ["大屁股", "abyssal underlord"],
    109: ["tb", "魂守"],
    110: [],
    111: ["神谕"],
    112: ["冰龙", "ww", "wyvern"],
    113: ["电狗", "aw", "天穹"],
    114: ["大圣", "mk", "悟空"],
    119: ["花仙子", "dw", "邪影"],
    120: ["滚滚", "pango"],
    121: ["墨客", "grim"],
    123: ["小松鼠", "hood", "森海"],
    126: ["紫猫", "虚无"],
    128: ["老奶奶", "snap"],
    129: ["马尔斯"],
    131: ["百戏", "马戏团", "ring master"],
    135: ["大锤", "dawn", "破晓"],
    136: [],
    137: ["兽", "pb", "大兽", "原始兽"],
    138: ["碧灵", "女枪"],
    145: ["鸟人"],
    150: ["贝格", "小贝", "波格", "舒格斯", "双人组", "bex & bogg", "bex and bogg"],
    155: ["青蛙", "云游乐手"],
}


def fetch_json(url: str):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Dota2HeroRandomizer data builder)",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(request, timeout=40) as response:
        return json.loads(response.read().decode("utf-8"))


def load_inputs(args):
    if args.zh_json:
        official = json.loads(Path(args.zh_json).read_text(encoding="utf-8"))
    else:
        official = fetch_json(OFFICIAL_URL)
    if args.raw_json:
        raw = json.loads(Path(args.raw_json).read_text(encoding="utf-8"))
    else:
        raw = fetch_json(RAW_URL)
    return official, raw


def clean_number(value):
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, float):
        return round(value, 2)
    return value


def build_heroes(official, raw):
    official_list = official["result"]["data"]["heroes"]
    official_by_id = {int(hero["id"]): hero for hero in official_list}
    raw_by_id = {int(key): value for key, value in raw.items()}

    ids = sorted(set(official_by_id) | set(raw_by_id))
    missing_official = sorted(set(raw_by_id) - set(official_by_id))
    missing_raw = sorted(set(official_by_id) - set(raw_by_id))
    if missing_official or missing_raw:
        print(
            f"提示：官网独有 {missing_raw}，dotaconstants 独有 {missing_official}；"
            "缺失项会尽量用另一来源补齐。",
            file=sys.stderr,
        )

    heroes = []
    for hero_id in ids:
        official_hero = official_by_id.get(hero_id, {})
        raw_hero = raw_by_id.get(hero_id, {})

        name = raw_hero.get("name") or official_hero.get("name", "")
        key = name.replace("npc_dota_hero_", "")
        img_path = raw_hero.get("img", f"/apps/dota2/images/dota_react/heroes/{key}.png?")
        file_name = img_path.split("?")[0].rstrip("/").split("/")[-1]

        attr_code = official_hero.get("primary_attr")
        attr = ATTR_BY_CODE.get(attr_code) or raw_hero.get("primary_attr")
        if attr not in {"str", "agi", "int", "all"}:
            raise ValueError(f"英雄 {hero_id} 的主属性无法识别：{attr!r}")

        english_name = (
            official_hero.get("name_english_loc")
            or raw_hero.get("localized_name")
            or key.replace("_", " ").title()
        )
        raw_english_name = raw_hero.get("localized_name") or english_name
        # dotaconstants 自带的 aliases 里混有角色本名等生僻词（如 Drow Ranger 的 Traxex
        # 会包含 "axe" 子串），只用于展示数据，不放进搜索别名，避免误匹配。
        aliases: list[str] = []
        seen = set()
        for alias in SEARCH_ALIASES.get(hero_id, []):
            alias = str(alias).strip()
            if alias and alias.lower() not in seen:
                seen.add(alias.lower())
                aliases.append(alias)

        heroes.append(
            {
                "id": hero_id,
                "key": key,
                "file": file_name,
                "zh": official_hero.get("name_loc") or english_name,
                "en": english_name,
                "rawEn": raw_english_name,
                "attr": attr,
                "attack": raw_hero.get("attack_type") or "Melee",
                "roles": raw_hero.get("roles") or [],
                "complexity": int(official_hero.get("complexity") or 1),
                "stats": {
                    "str": clean_number(raw_hero.get("base_str")),
                    "agi": clean_number(raw_hero.get("base_agi")),
                    "int": clean_number(raw_hero.get("base_int")),
                    "ms": clean_number(raw_hero.get("move_speed")),
                    "range": clean_number(raw_hero.get("attack_range")),
                },
                "aliases": aliases,
            }
        )

    # 按官方界面分组：力量 → 敏捷 → 智力 → 全才；组内沿用官方英雄列表顺序
    official_rank = {int(hero["id"]): index for index, hero in enumerate(official_list)}
    fallback_rank = len(official_rank)
    heroes.sort(
        key=lambda hero: (
            ATTR_ORDER.index(hero["attr"]),
            official_rank.get(hero["id"], fallback_rank),
            hero["id"],
        )
    )

    return heroes


def render_js(heroes) -> str:
    lines = [
        "/*",
        f" * Dota 2 英雄数据（共 {len(heroes)} 位）",
        " * 由 tools/build_heroes.py 自动生成，请勿手动修改。",
        " * 中文名 / 难度：Dota 2 官方中文英雄列表；头像 / 定位 / 基础属性：OpenDota dotaconstants。",
        " * 头像地址：" + CDN_BASE + "<file>",
        " */",
        "window.DOTA_HEROES = [",
    ]
    for hero in heroes:
        lines.append("  " + json.dumps(hero, ensure_ascii=False, separators=(",", ":")) + ",")
    lines.append("];")
    lines.append("")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="生成 Dota 2 英雄数据文件")
    parser.add_argument("--zh-json", help="本地官网 herolist JSON 文件（离线时使用）")
    parser.add_argument("--raw-json", help="本地 dotaconstants heroes.json 文件（离线时使用）")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT), help="输出的 heroes.js 路径")
    args = parser.parse_args()

    official, raw = load_inputs(args)
    heroes = build_heroes(official, raw)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(render_js(heroes), encoding="utf-8")

    counts = {}
    for hero in heroes:
        counts[hero["attr"]] = counts.get(hero["attr"], 0) + 1
    print(f"已生成 {output}：{len(heroes)} 位英雄，属性分布 {counts}（{date.today().isoformat()}）")


if __name__ == "__main__":
    main()
