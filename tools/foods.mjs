// Rebuilds the food list from USDA FoodData Central (FNDDS). Run: node tools/foods.mjs
// Uses FDC_API_KEY if it is set, otherwise USDA's public DEMO_KEY, which allows only a few requests an hour.
// Nutrient numbers are copied exactly as USDA gives them. Only the short names, groups, diet kinds, allergens and swaps are ours.
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url), key = process.env.FDC_API_KEY || 'DEMO_KEY';
// [USDA id, short name, group, kind: p plant, d dairy, e egg, s seafood, m meat, usual allergens, serving name, grams, better swaps, search words]
const LIST = [
  [2705968, 'Chicken breast, grilled, no skin', 'Meat', 'm', '', '1 medium breast', 120, [], 'murgh'],
  [2706039, 'Chicken thigh, grilled, with skin', 'Meat', 'm', '', '1 cup, diced', 135, [2705968], 'murgh'],
  [2705973, 'Fried chicken breast, coated', 'Fast food', 'm', 'gluten,egg,milk', '1 medium breast', 175, [2705968, 2706319], 'broast kfc crispy'],
  [2706437, 'Chicken curry', 'Dishes', 'm', '', '1 cup', 240, [], 'murgh salan karahi'],
  [2706388, 'Beef curry', 'Dishes', 'm', '', '1 cup', 240, [2706437, 2707431], 'gosht salan'],
  [2706413, 'Lamb or mutton with gravy', 'Dishes', 'm', '', '1 cup', 244, [2706437, 2707431], 'gosht salan'],
  [2705907, 'Lamb mince, cooked', 'Meat', 'm', '', '1 patty', 85, [2705968, 2707425], 'keema qeema'],
  [2705908, 'Goat, cooked', 'Meat', 'm', '', '1 cup', 135, [], 'mutton bakra'],
  [2705824, 'Beef steak', 'Meat', 'm', '', '1 thin steak', 120, [2705968], 'gosht'],
  [2705855, 'Beef patty', 'Meat', 'm', '', '1 medium patty', 85, [2705968, 2707381], 'burger keema chapli'],
  [2706319, 'Tilapia, baked', 'Seafood', 's', 'fish', '1 fillet', 90, [], 'machli fish'],
  [2706286, 'Salmon, baked', 'Seafood', 's', 'fish', '1 fillet', 140, [], 'machli fish'],
  [2706244, 'Fried cod', 'Seafood', 's', 'fish,gluten', '1 fillet', 140, [2706319, 2706286], 'machli fish'],
  [2706460, 'Fish curry', 'Dishes', 's', 'fish', '1 cup', 240, [], 'machli salan'],
  [2707154, 'Egg, boiled or poached', 'Eggs', 'e', 'egg', '1 egg', 50, [], 'anda'],
  [2707159, 'Egg, fried in butter', 'Eggs', 'e', 'egg,milk', '1 egg', 55, [2707154], 'anda'],
  [2708408, 'White rice, cooked, no fat added', 'Grains', 'p', '', '1 cup', 158, [2708414, 2707425], 'chawal'],
  [2708414, 'Brown rice, cooked, no fat added', 'Grains', 'p', '', '1 cup', 195, [2707425], 'chawal'],
  [2707713, 'Roti (chapati)', 'Grains', 'p', 'gluten', '1 medium, 7 inch', 40, [], 'chapatti phulka bread'],
  [2707613, 'Naan', 'Grains', 'd', 'gluten,milk', '1 naan, 10 inch', 177, [2707713], 'bread kulcha'],
  [2707715, 'Paratha', 'Grains', 'p', 'gluten', '1 paratha', 70, [2707713], 'bread'],
  [2707714, 'Puri', 'Grains', 'p', 'gluten', '1 puri', 36, [2707713], 'poori bread'],
  [2707709, 'Whole wheat bread', 'Grains', 'p', 'gluten', '1 slice', 36, [], 'brown bread toast'],
  [2707598, 'White bread', 'Grains', 'p', 'gluten', '1 slice', 28, [2707709], 'double roti toast'],
  [2708489, 'Oats, dry', 'Grains', 'p', 'gluten', 'half a cup', 40, [], 'porridge oatmeal'],
  [2708389, 'Oatmeal made with milk', 'Grains', 'd', 'gluten,milk', '1 cup', 240, [], 'porridge dalia'],
  [2708453, 'Corn flakes', 'Grains', 'p', 'gluten', '1 cup', 30, [2708489, 2708389], 'cereal'],
  [2706538, 'Chicken biryani', 'Dishes', 'm', '', '1 cup', 196, [], 'rice'],
  [2708985, 'Vegetable biryani', 'Dishes', 'p', '', '1 cup', 172, [], 'rice'],
  [2706490, 'Meat biryani', 'Dishes', 'm', '', '1 cup', 196, [2706538, 2708985], 'rice beef mutton'],
  [2707425, 'Lentils (daal), cooked, no fat added', 'Pulses', 'p', '', '1 cup', 180, [], 'dal masoor'],
  [2707424, 'Lentils (daal), cooked with fat', 'Pulses', 'p', '', '1 cup', 185, [2707425], 'dal tarka'],
  [2707431, 'Lentil curry', 'Dishes', 'p', '', '1 cup', 240, [], 'dal salan'],
  [2707416, 'Chickpeas, cooked, no fat added', 'Pulses', 'p', '', '1 cup', 180, [], 'chana cholay'],
  [2707415, 'Chickpeas, cooked with fat', 'Pulses', 'p', '', '1 cup', 185, [2707416], 'chana cholay'],
  [2707381, 'Kidney beans, cooked, no fat added', 'Pulses', 'p', '', '1 cup', 180, [], 'rajma lobia'],
  [2709631, 'Palak paneer', 'Dishes', 'd', 'milk', '1 cup', 200, [], 'saag spinach cheese'],
  [2710067, 'Vegetable curry', 'Dishes', 'p', '', '1 cup', 240, [], 'sabzi salan'],
  [2709621, 'Spinach, cooked with fat', 'Vegetables', 'p', '', '1 cup', 185, [2709615], 'palak saag sabzi'],
  [2709615, 'Spinach, cooked, no fat added', 'Vegetables', 'p', '', '1 cup', 180, [], 'palak saag sabzi'],
  [2709947, 'Okra, cooked with fat', 'Vegetables', 'p', '', '1 cup', 165, [2709944], 'bhindi sabzi'],
  [2709944, 'Okra, cooked, no fat added', 'Vegetables', 'p', '', '1 cup', 160, [], 'bhindi sabzi'],
  [2709900, 'Cauliflower, cooked with fat', 'Vegetables', 'p', '', '1 cup', 160, [], 'gobi sabzi'],
  [2709388, 'Potato, boiled, no fat added', 'Vegetables', 'p', '', '1 medium', 170, [], 'aloo'],
  [2709719, 'Tomato', 'Vegetables', 'p', '', '1 whole', 125, [], 'tamatar salad'],
  [2709784, 'Cucumber', 'Vegetables', 'p', '', '1 cup', 120, [], 'kheera salad'],
  [2709660, 'Carrot, raw', 'Vegetables', 'p', '', '1 carrot', 60, [], 'gajar salad'],
  [2709224, 'Banana', 'Fruit', 'p', '', '1 banana', 126, [], 'kela'],
  [2709215, 'Apple', 'Fruit', 'p', '', '1 medium', 200, [], 'saib'],
  [2709242, 'Mango', 'Fruit', 'p', '', '1 mango', 210, [], 'aam'],
  [2709171, 'Orange', 'Fruit', 'p', '', '1 orange', 154, [], 'malta kinnow'],
  [2709238, 'Guava', 'Fruit', 'p', '', '1 guava', 55, [], 'amrood'],
  [2709203, 'Dates', 'Fruit', 'p', '', '3 dates', 24, [], 'khajoor'],
  [2709270, 'Watermelon', 'Fruit', 'p', '', '1 small wedge', 218, [], 'tarbooz'],
  [2705385, 'Whole milk', 'Dairy', 'd', 'milk', '1 cup', 244, [], 'doodh'],
  [2705418, 'Yogurt, whole milk, plain', 'Dairy', 'd', 'milk', '1 cup', 245, [2705420], 'dahi curd'],
  [2705420, 'Yogurt, fat free, plain', 'Dairy', 'd', 'milk', '1 cup', 245, [], 'dahi curd'],
  [2705740, 'Paneer', 'Dairy', 'd', 'milk', 'a third of a cup', 80, [2705420, 2707416], 'cheese'],
  [2707486, 'Almonds', 'Nuts', 'p', 'nuts', '1 small handful', 28, [], 'badam'],
  [2707516, 'Peanuts, roasted, unsalted', 'Nuts', 'p', 'nuts', '1 small handful', 28, [], 'moong phali'],
  [2707537, 'Peanut butter', 'Nuts', 'p', 'nuts', '1 tablespoon', 16, [], ''],
  [2708730, 'Samosa', 'Snacks', 'p', 'gluten', '1 large', 100, [2707416, 2709215], ''],
  [2709422, 'Potato crisps', 'Snacks', 'p', '', '1 small bag', 28, [2707516, 2709388], 'chips lays'],
  [2707909, 'Chocolate chip cookie', 'Sweets', 'd', 'gluten,milk,egg', '1 large', 45, [2709203, 2709224], 'biscuit'],
  [2705632, 'Chocolate ice cream', 'Sweets', 'd', 'milk', '1 scoop', 120, [2705420, 2709242], 'kulfi'],
  [2709461, 'French fries, fast food', 'Fast food', 'p', '', '1 small order', 110, [2709388], 'chips'],
  [2706890, 'Cheeseburger, fast food', 'Fast food', 'm', 'gluten,milk', '1 burger', 110, [2705968, 2706538], ''],
  [2707003, 'Fried chicken sandwich, fast food', 'Fast food', 'm', 'gluten,egg', '1 regular', 140, [2705968], 'zinger burger'],
  [2710541, 'Cola', 'Drinks', 'p', '', '1 can', 372, [2710488, 2709171], 'coke pepsi soft drink'],
  [2710542, 'Diet cola', 'Drinks', 'p', '', '1 can', 360, [], 'coke pepsi soft drink'],
  [2710506, 'Tea with milk', 'Drinks', 'd', 'milk', '1 cup', 240, [2710488], 'chai doodh patti'],
  [2710488, 'Black tea, no sugar', 'Drinks', 'p', '', '1 cup', 240, [], 'chai qehwa'],
];
const NUM = { k: '208', p: '203', c: '205', f: '204', fi: '291', su: '269', sf: '606', na: '307', ca: '301', fe: '303', mg: '304', po: '306', vc: '401', va: '320', fo: '435', b12: '418' };
const raw = {}; for (let i = 0; i < LIST.length; i += 20) {
  const fdcIds = LIST.slice(i, i + 20).map(x => x[0]), r = await fetch(`https://api.nal.usda.gov/fdc/v1/foods?api_key=${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fdcIds, format: 'full' }) });
  if (!r.ok) { console.error(`USDA answered ${r.status}. ${r.status === 429 ? 'The hourly limit is used up; try later or set FDC_API_KEY.' : ''} Nothing was changed.`); process.exit(1); }
  for (const f of await r.json()) raw[f.fdcId] = f;
}
const foods = LIST.map(([id, name, group, kind, al, serve, g, swaps, also]) => {
  const f = raw[id]; if (!f) throw new Error(`USDA has no food ${id}`); if (f.dataType !== 'Survey (FNDDS)') throw new Error(`${id} is ${f.dataType}`);
  const n = Object.fromEntries(Object.entries(NUM).map(([k, no]) => [k, f.foodNutrients.find(x => x.nutrient.number === no)?.amount ?? null]));
  return { id, name, usda: f.description, group, kind, al: al ? al.split(',') : [], serve, g, swaps, also, ...n };
});
writeFileSync(new URL('prototype/js/foods.js', root), `// Made by tools/foods.mjs. Do not edit by hand.\n// Values per 100 g from USDA FoodData Central, FNDDS. null means USDA gives no value. Names, groups, kinds, allergens and swaps are ours.\nexport const FOODS = [\n${foods.map(f => '  ' + JSON.stringify(f)).join(',\n')}\n];\n`);
const file = new URL('backend/seeds/reference.json', root), text = readFileSync(file, 'utf8'), at = text.indexOf('"foods": ['), end = text.indexOf(']', text.lastIndexOf('"ref"')); // food rows hold no nested lists
const rows = foods.map(f => '  ' + JSON.stringify({ ref: String(f.id), name: f.name, kcal: f.k, protein: f.p, carbs: f.c, fat: f.f, fibre: f.fi, sugar: f.su, satFat: f.sf, sodiumMg: f.na, calciumMg: f.ca, ironMg: f.fe, magnesiumMg: f.mg, potassiumMg: f.po, vitaminCMg: f.vc, vitaminAUg: f.va, folateUg: f.fo, b12Ug: f.b12, group: f.group, kind: f.kind, allergens: f.al.join(','), serving: f.serve, grams: f.g, search: f.also })).join(',\n');
const next = text.slice(0, at) + '"foods": [\n' + rows + '\n ' + text.slice(end); JSON.parse(next); writeFileSync(file, next);
console.log(`${foods.length} foods written to the prototype and the backend seed`);
