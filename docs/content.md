# Content and daily rotation

All of this lives in `src/shared/daily.ts`. The client and the server run the same code, so they always agree on the day's shift.

## How a day is picked

`shiftFor(date)` takes a UTC date (`YYYY-MM-DD`):

- `n` = days since 1970-01-01.
- Every slot takes turns by `n`, so the same job never appears two days running.
- A seeded PRNG (mulberry32, hashed from `n`) picks each job's dirt amounts and wash seed.
- **Shift number** = days since launch (7 Dec 2026 = Shift #1) + 1.

| Slot | Normal months | December |
|---|---|---|
| 1 | Dish: `DISHES[n % 3]` | Christmas object `XMAS[2n % 14]` |
| 2 | Object: `ITEMS[n % 16]` | Christmas object `XMAS[(2n + 1) % 14]` |
| 3 | Car: `CARS[n % 5]` | Santa's Sleigh on even days and every day from the 24th; otherwise the normal car |

**Colours:**

- Dishes take the glaze `GLAZES[2n % 5]`.
- Cars take the paint `PAINTS[3n % 8]`.
- The sleigh is always red.
- Steps of 2 and 3 never land on the same colour two days in a row.

**Dirt per job:** grime coat 0.8–1.0, mud 0.4–0.9, tar 0.2–0.8.

**Pay:** 15 coins per dish or object, 60 for the car (90 a shift before the streak bonus).

The full year is in [schedule.json](schedule.json). To regenerate it after changing the rotation:

```sh
node --experimental-strip-types tools/schedule.ts
```

## Every job

### Dishes (slot 1)

| Model | Title |
|---|---|
| `dish_plate.glb` | Dinner Plate |
| `dish_bowl.glb` | Soup Bowl |
| `dish_mug.glb` | Coffee Mug |

Glazes: `#2f6fd6` `#d94f3d` `#2e9e6a` `#e0a72e` `#7a4fc9`.

Dishes get food dirt: grease, sauce on the eating side and burnt crust.

### Objects (slot 2)

| Model | Title | Source |
|---|---|---|
| `toy_bear.glb` | Teddy Bear | Built in Blender (`make_assets.py`) |
| `obj_toaster.glb` | Toaster | Kenney Furniture Kit |
| `obj_radio.glb` | Old Radio | Kenney |
| `obj_blender.glb` | Blender | Kenney |
| `obj_coffee_machine.glb` | Coffee Machine | Kenney |
| `obj_microwave.glb` | Microwave | Kenney |
| `obj_lamp.glb` | Table Lamp | Kenney |
| `obj_trash_can.glb` | Trash Can | Kenney |
| `obj_plant_pot.glb` | Plant Pot | Kenney |
| `obj_tv.glb` | Old TV | Kenney |
| `obj_laptop.glb` | Laptop | Kenney |
| `obj_speaker.glb` | Speaker | Kenney |
| `obj_chest.glb` | Treasure Chest | Kenney Survival Kit |
| `obj_crate.glb` | Wooden Crate | Kenney Survival Kit |
| `obj_anvil.glb` | Anvil | Kenney Survival Kit |
| `obj_barrel.glb` | Barrel | Kenney Survival Kit |

Objects and toys get mud. They keep their own colours.

### Vehicles (slot 3)

| Model | Title |
|---|---|
| `car_sedan.glb` | Family Sedan |
| `car_suv.glb` | Weekend SUV |
| `car_coupe.glb` | Sport Coupe |
| `car_compact.glb` | City Compact |
| `car_gt.glb` | Street GT |
| `car_sleigh.glb` | Santa's Sleigh (December only) |

Paints: `#1f6fb2` `#c8302b` `#f2b705` `#2e8b57` `#f5f1e8` `#e46a1f` `#5b3fa8` `#20b2aa`.

Cars have real separate doors and panels. They get road film everywhere, mud caked low and tar splats.

### December set (slots 1 and 2)

All are built from primitives in `tools/make_xmas.py`:

Gingerbread House, Candy Cane, Snow Globe, Ornament, Gift Box, Gingerbread Man, Stocking, Snowman, Sleigh Bell, Cocoa Mug, Christmas Tree, Nutcracker, Wreath, Lantern.

## Overtime jobs

`overtimeShift(seed)` rolls a random set:

- One dish, in a random glaze.
- One object.
- One car, in a random paint.

The December set and the sleigh never appear in overtime. Overtime is per player and never ranked.
