"""Apply the supplied floor changes to an exported layout, preserving other edits."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("export", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
data = json.loads(args.export.read_text(encoding="utf-8"))
seed = json.loads(Path(__file__).with_name("layout.json").read_text(encoding="utf-8"))
floors = {f["floor"]: f for f in data["floors"]}
reference = {f["floor"]: f for f in seed["floors"]}
for level in [3, 13]:
    floor = floors[level]
    rooms = {r["id"]: r for r in floor["rooms"]}
    defaults = {r["id"]: r for r in reference[level]["rooms"]}
    if level == 3:
        for index in [26, 27, 31]:
            room = rooms[f"f3-room-{index}"]
            room.update(type="plain", name="Техническое помещение")
            room.pop("furnitureLayout", None)
            room.get("editorLabel", {}).pop("lines", None)
    else:
        office = rooms["f13-room-6"]
        meeting = rooms.get("f13-room-7")
        if meeting:
            for room, expected in [(office, (207.4,45.7,83.79,92.34)), (meeting, (294.04,46.27,84.93,90.63))]:
                if tuple(room.get(k) for k in ("x","y","w","h")) != expected or room.get("polygon") or room.get("editorContourDoors"):
                    raise SystemExit("Геометрия целевой комнаты изменена: " + room["id"])
            if any(obj.get("roomId") == meeting["id"] for obj in floor["desks"] + floor.get("secretaries", [])):
                raise SystemExit("К объединяемой переговорной привязано рабочее место.")
            for key in ["w", "doorSide", "doorAt"]:
                office[key] = defaults[office["id"]][key]
            floor["rooms"].remove(meeting)
        elif office["w"] != defaults[office["id"]]["w"]:
            raise SystemExit("Переговорная отсутствует, проверьте границы кабинета.")
        floor["printStations"] = []
        reception = rooms["f13-room-12"]
        if any(s.get("roomId") == reception["id"] and s.get("code") == reception.get("roomCode") for s in floor.get("secretaries", [])):
            reception.pop("roomCode", None)
with args.output.open("x", encoding="utf-8") as target:
    json.dump(data, target, ensure_ascii=False, separators=(",", ":"))
